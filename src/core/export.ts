import { runtimeProduct, type Project } from './project'
import { engineFor } from './engines/registry'
import { normalizeLiveOrigin, type RuntimeLiveConfig } from './live'
import css from './runtime/player.css?raw'
import { visualStyles } from './runtime/themes'

export function resolveLiveConfig(project: Project, options?: { live?: RuntimeLiveConfig | null }): RuntimeLiveConfig | undefined {
  if (options?.live === null) return undefined
  if (options?.live) {
    const origin = normalizeLiveOrigin(options.live.origin)
    if (origin && options.live.productId.trim()) return { productId: options.live.productId.trim(), origin }
    return undefined
  }
  if (project.live?.enabled === false) return undefined
  const explicitOrigin = normalizeLiveOrigin(project.live?.origin)
  if (project.live?.enabled === true && explicitOrigin) {
    return { productId: project.id, origin: explicitOrigin }
  }
  const hosted = typeof document !== 'undefined' &&
    document.querySelector('meta[name="mpf-storage"]')?.getAttribute('content') === 'server'
  if (hosted && typeof window !== 'undefined') {
    const origin = normalizeLiveOrigin(window.location.origin)
    if (origin) return { productId: project.id, origin }
  }
  return undefined
}

export function buildProductHtml(product: Project, options?: { live?: RuntimeLiveConfig | null }) {
  const { runtime, styles = '' } = engineFor(product.engineId)
  const live = resolveLiveConfig(product, options)
  const payload = {
    ...runtimeProduct<Project['config']>(product),
    ...(product.engineId === 'custom' ? { config: { category: product.config.category } } : {}),
    ...(live ? { live } : {}),
  }
  const data = JSON.stringify(payload).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')
  const connectDirective = live ? ` connect-src ${live.origin};` : ''
  const csp = `default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:;${connectDirective} base-uri 'none'; form-action 'none'`

  if (product.engineId === 'custom') {
    const rawHtml = product.config.html || ''
    const injection = `<meta http-equiv="Content-Security-Policy" content="${csp}">\n<script type="application/json" id="product-config">${data}</script>\n<script>${runtime}</script>`
    if (/<head(?:\s[^>]*)?>/i.test(rawHtml)) {
      return rawHtml.replace(/<head(?:\s[^>]*)?>/i, match => `${match}\n${injection}`)
    }
    if (/<html(?:\s[^>]*)?>/i.test(rawHtml)) {
      return rawHtml.replace(/<html(?:\s[^>]*)?>/i, match => `${match}\n<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${injection}</head>`)
    }
    return `<!doctype html>\n<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${injection}</head><body>${rawHtml}</body></html>`
  }

  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<title>数字产品</title><link rel="icon" href="data:,"><style>${css}\n${styles}\n${visualStyles}</style></head>
<body><main id="app"></main><script type="application/json" id="product-config">${data}</script>
<script>${runtime}</script></body></html>`
}

export function filename(name: string, extension: string) {
  const clean = name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim().replace(/[. ]+$/, '').slice(0, 100)
  const valid = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(clean) ? '_' + clean : clean
  return `${valid || '未命名产品'}.${extension}`
}

export function download(content: string, type: string, name: string) {
  downloadBlob(new Blob([content], { type }), name)
}

export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function localDataUrl(blob: Blob) {
  return new Promise<string>((resolve,reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('无法读取待保存的文件。'))
    reader.onload = () => resolve(String(reader.result))
    reader.readAsDataURL(blob)
  })
}
