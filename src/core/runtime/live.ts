import { normalizeLiveOrigin, safeHttpUrl, type LiveAnnouncement, type LivePayload, type RuntimeLiveConfig } from '../live'
import type { Info } from '../schema'

let activeConfig: RuntimeLiveConfig | undefined
let cachedAnnouncement: LiveAnnouncement | null = null
let cachedShopUrl = ''
let cachedVisitorId = ''
let mountedAnchor: HTMLElement | undefined

function isEmbeddedOrDiagnostic(): boolean {
  if (typeof window === 'undefined') return true
  if (window.parent !== window) return true
  if ('mpfDiagnostic' in window) return true
  return false
}

function getVisitorId(): string {
  if (cachedVisitorId) return cachedVisitorId
  try {
    const existing = localStorage.getItem('mpf_vid')
    if (existing && existing.length >= 8) {
      cachedVisitorId = existing
      return existing
    }
    const next = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `v-${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}`
    localStorage.setItem('mpf_vid', next)
    cachedVisitorId = next
    return next
  } catch {
    cachedVisitorId = `s-${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}`
    return cachedVisitorId
  }
}

function postEvent(type: 'open' | 'complete') {
  if (!activeConfig || isEmbeddedOrDiagnostic()) return
  const { origin, productId } = activeConfig
  try {
    void fetch(`${origin}/api/public/products/${encodeURIComponent(productId)}/event`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type, visitorId: getVisitorId() }),
      mode: 'cors',
      credentials: 'omit',
      keepalive: true,
    }).catch(() => {})
  } catch { /* Silent degradation when offline or restricted. */ }
}

function applyOverrides(info: Info, overrides: LivePayload['overrides']): boolean {
  let changed = false
  for (const key of ['subtitle', 'description', 'resultNote', 'disclaimer', 'brand'] as const) {
    const value = overrides[key]
    if (typeof value === 'string' && value.trim() && info[key] !== value) {
      info[key] = value
      changed = true
    }
  }
  return changed
}

function fillAnnouncement(box: HTMLElement) {
  const data = cachedAnnouncement
  if (!data || !data.enabled || (!data.title.trim() && !data.body.trim())) {
    box.replaceChildren()
    box.hidden = true
    return
  }
  box.replaceChildren()
  box.hidden = false

  if (data.badge.trim()) {
    const badge = document.createElement('span')
    badge.className = 'live-announcement-badge'
    badge.textContent = data.badge.trim()
    box.append(badge)
  }
  if (data.title.trim()) {
    const title = document.createElement('h2')
    title.className = 'live-announcement-title'
    title.textContent = data.title.trim()
    box.append(title)
  }
  if (data.body.trim()) {
    const body = document.createElement('p')
    body.className = 'live-announcement-body'
    body.textContent = data.body.trim()
    box.append(body)
  }

  const ctaUrl = safeHttpUrl(data.ctaUrl || cachedShopUrl)
  const copyText = data.copyText.trim()
  if (ctaUrl || copyText) {
    const actions = document.createElement('div')
    actions.className = 'live-announcement-actions'
    if (ctaUrl) {
      const link = document.createElement('a')
      link.className = 'live-announcement-link'
      link.href = ctaUrl
      link.target = '_blank'
      link.rel = 'noopener noreferrer'
      link.textContent = data.ctaLabel.trim() || '了解更多'
      actions.append(link)
    }
    if (copyText) {
      const copyBtn = document.createElement('button')
      copyBtn.type = 'button'
      copyBtn.className = 'secondary live-announcement-copy'
      const defaultLabel = data.copyLabel.trim() || '复制口令/联系'
      copyBtn.textContent = defaultLabel
      copyBtn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(copyText)
          copyBtn.textContent = '已复制'
          window.setTimeout(() => { copyBtn.textContent = defaultLabel }, 1800)
        } catch {
          copyBtn.textContent = copyText
        }
      })
      actions.append(copyBtn)
    }
    box.append(actions)
  }
}

export function initLiveOps(product: { info: Info; live?: Partial<RuntimeLiveConfig> }, onRefresh?: () => void) {
  if (isEmbeddedOrDiagnostic()) return
  const origin = normalizeLiveOrigin(product.live?.origin)
  const productId = product.live?.productId?.trim() ?? ''
  if (!origin || !productId) return

  activeConfig = { origin, productId }
  postEvent('open')

  try {
    const signal = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? AbortSignal.timeout(2500)
      : undefined
    void fetch(`${origin}/api/public/products/${encodeURIComponent(productId)}/live`, {
      mode: 'cors',
      credentials: 'omit',
      cache: 'no-store',
      ...(signal ? { signal } : {}),
    })
      .then(res => (res.ok ? res.json() : null))
      .then((payload: LivePayload | null) => {
        if (!payload || typeof payload !== 'object') return
        cachedAnnouncement = payload.announcement ?? null
        cachedShopUrl = safeHttpUrl(payload.shopUrl)
        const changed = payload.overrides ? applyOverrides(product.info, payload.overrides) : false
        if (mountedAnchor && mountedAnchor.isConnected) fillAnnouncement(mountedAnchor)
        if (changed) onRefresh?.()
      })
      .catch(() => {})
  } catch { /* Ignore offline or network timeout. */ }
}

export function reportComplete() {
  postEvent('complete')
}

export function mountAnnouncement(container: HTMLElement) {
  const box = document.createElement('aside')
  box.className = 'live-announcement'
  box.setAttribute('aria-label', '推荐信息')
  fillAnnouncement(box)
  mountedAnchor = box
  container.append(box)
}
