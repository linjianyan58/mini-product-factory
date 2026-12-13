import { z } from 'zod'
import { imagePattern } from '../core/schema'
import { modelConfigured, modelUrl, type ApiSettings } from './completion'
import { requestServerModel } from './server-models'

const imageResponse = z.object({ data: z.array(z.object({ b64_json: z.string().nullish() })).min(1) })
const maxBytes = 10 * 1024 * 1024

export class ImageRequestError extends Error {
  constructor(message: string, readonly pauseBatch: boolean) { super(message) }
}

function toBitmap(base64: string) {
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0
  if (Math.floor(base64.length * 3 / 4) - padding > maxBytes) throw new Error('封面超过 10 MB，请改用较小的图像或压缩后上传。')
  let bytes: string
  try { bytes = atob(base64.slice(0, 48)) } catch { throw new Error('图片模型返回了无效的 Base64。') }
  const format = bytes.startsWith('\x89PNG\r\n\x1a\n') ? 'png' :
    bytes.startsWith('\xff\xd8\xff') ? 'jpeg' :
    bytes.startsWith('RIFF') && bytes.slice(8, 12) === 'WEBP' ? 'webp' :
    bytes.startsWith('GIF87a') || bytes.startsWith('GIF89a') ? 'gif' :
    bytes.slice(4, 8) === 'ftyp' && /avif|avis/.test(bytes.slice(8)) ? 'avif' : ''
  const data = `data:image/${format};base64,${base64}`
  if (!imagePattern.test(data)) throw new Error('图片模型必须返回支持的位图。')
  return data
}

export type ImageOrientation = 'landscape' | 'portrait'

export async function requestCover(
  settings: ApiSettings,
  prompt: string,
  signal: AbortSignal,
  transport = fetch,
  orientation: ImageOrientation = 'landscape',
) {
  if (!modelConfigured(settings)) throw new Error('请先配置图片接口、模型和密钥。')
  const endpoint = settings.serverManaged ? '' : modelUrl(settings.endpoint, '/images/generations')
  const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(180_000)])
  const dimensions = settings.provider === 'agnes'
    ? { size: '1K', ratio: orientation === 'portrait' ? '2:3' : '3:2', return_base64: true }
    : { n: 1, size: orientation === 'portrait' ? '1024x1536' : '1536x1024' }
  let response: Response
  try {
    response = settings.serverManaged
      ? await requestServerModel('image', settings.provider, prompt, requestSignal, transport, orientation)
      : await transport(endpoint, {
      method: 'POST', headers: { Authorization: `Bearer ${settings.key.trim()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: settings.model.trim(), prompt: prompt.trim(), ...dimensions }),
      credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
      signal: requestSignal,
    })
  } catch (error) {
    if (signal.aborted) throw error
    throw new ImageRequestError(settings.serverManaged ? '无法连接工作台的图片服务，请检查服务器。' :
      '图片接口无法连接。请检查网络和 CORS，或复制提示词生成后上传。', true)
  }
  if (!response.ok) {
    const limited = response.status === 429
    throw new ImageRequestError(limited ? '图片服务已限流，请稍后继续补图。' :
      `图片 API 返回 HTTP ${response.status}。` + (settings.serverManaged ? '请检查服务器中的图片模型配置。' : '请核对接口、权限和模型。'),
      limited || [401, 402, 403, 404, 405].includes(response.status) || (settings.serverManaged === true && response.status === 503))
  }
  const body = imageResponse.safeParse(await response.json().catch(() => null))
  const encoded = body.success && body.data.data[0].b64_json?.trim()
  if (!encoded) throw new Error('图片接口未返回 b64_json。请使用支持内嵌位图的接口，或生成后手动上传。')
  return toBitmap(encoded)
}

export async function prepareGeneratedImage(data: string, maxEdge?: number) {
  const image = new Image()
  image.src = data
  try { await image.decode() } catch { throw new Error('浏览器无法读取生成的图片，请重试。') }
  if (!maxEdge) return data

  const scale = Math.min(1, maxEdge / Math.max(image.naturalWidth, image.naturalHeight))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
  const context = canvas.getContext('2d')
  if (!context) return data
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  const compressed = canvas.toDataURL('image/webp', .84)
  return imagePattern.test(compressed) && (scale < 1 || compressed.length < data.length) ? compressed : data
}
