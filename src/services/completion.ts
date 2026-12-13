import { z } from 'zod'
import type { ApiSettings } from './providers'
import { requestServerModel } from './server-models'

export type { ApiSettings } from './providers'
const response = z.object({ choices: z.array(z.object({
  finish_reason: z.string().nullable().optional(), message: z.object({ content: z.string().nullable(), refusal: z.string().nullable().optional() }),
})).min(1) })

export const modelConfigured = (settings: ApiSettings) => Boolean(settings.model.trim() &&
  (settings.serverManaged ? settings.provider : settings.endpoint.trim() && settings.key.trim()))

export function modelUrl(endpoint: string, route: '/chat/completions' | '/images/generations') {
  let url: URL
  try { url = new URL(endpoint.trim()) } catch { throw new Error('请输入有效的 API Endpoint。') }
  const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
  if (url.username || url.password || url.hash || (url.protocol !== 'https:' && !(loopback && url.protocol === 'http:'))) {
    throw new Error('请使用 HTTPS Endpoint，本机服务可用 localhost HTTP。')
  }
  const path = url.pathname.replace(/\/+$/, '')
  url.pathname = path.endsWith(route) ? path : (path || '/v1') + route
  return url.toString()
}

export const completionUrl = (endpoint: string) => modelUrl(endpoint, '/chat/completions')

function providerOptions(settings: ApiSettings) {
  if (settings.provider === 'deepseek') return {
    response_format: { type: 'json_object' }, thinking: { type: 'disabled' }, max_tokens: 16384,
  }
  if (settings.provider === 'mimo' && /^mimo-v2\.6-(flash|pro|pro-ultraspeed)$/.test(settings.model.trim())) return {
    response_format: { type: 'json_object' }, max_completion_tokens: 16384,
  }
  if (settings.provider === 'agnes') return { max_tokens: 16384 }
  return {}
}

export async function requestConfiguration(settings: ApiSettings, prompt: string, abort: AbortSignal, transport = fetch) {
  if (!modelConfigured(settings)) throw new Error('请配置文字模型的接口和密钥。')
  const endpoint = settings.serverManaged ? '' : completionUrl(settings.endpoint)
  const signal = AbortSignal.any([abort, AbortSignal.timeout(90_000)])
  let result: Response
  try {
    result = settings.serverManaged ? await requestServerModel('text', settings.provider, prompt, signal, transport) : await transport(endpoint, {
      method: 'POST', headers: { Authorization: `Bearer ${settings.key.trim()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: settings.model.trim(), stream: false,
        messages: [{ role: 'user', content: prompt }], ...providerOptions(settings) }),
      credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
      signal,
    })
  } catch (error) {
    if (abort.aborted) throw error
    throw new Error(settings.serverManaged ? '无法连接工作台的 AI 服务，请检查服务器。' :
      '接口无法连接。请检查网络、Endpoint 与浏览器 CORS 设置，或切换外部 AI 模式。')
  }
  if (!result.ok) throw new Error(`API 返回 HTTP ${result.status}。` +
    (settings.serverManaged ? '请检查服务器中的文字模型配置。' : '请检查模型、密钥与权限，或使用外部 AI 模式。'))
  const parsed = response.safeParse(await result.json().catch(() => null))
  if (!parsed.success) throw new Error('API 返回格式与 Chat Completions 不兼容。可改用外部 AI 模式。')
  const choice = parsed.data.choices[0]
  if (choice.finish_reason === 'length') throw new Error('生成内容超出模型的返回长度。请缩小需求范围后重试。')
  if (choice.message.refusal) throw new Error('模型未返回配置 JSON。')
  return choice.message.content ?? ''
}
