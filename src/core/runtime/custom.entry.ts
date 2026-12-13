import { normalizeLiveOrigin, type RuntimeLiveConfig } from '../live'
import type { Info } from '../schema'
import { initLiveOps, mountAnnouncement } from './live'
import { renderQrSvg } from './qr'

type ProductPayload = {
  info: Info
  config: Record<string, unknown>
  live?: RuntimeLiveConfig
}

function readPayload(): ProductPayload {
  const raw = document.getElementById('product-config')?.textContent
  if (!raw) return { info: {} as Info, config: {} }
  try { return JSON.parse(raw) as ProductPayload }
  catch { return { info: {} as Info, config: {} } }
}

function isEmbeddedOrDiagnostic(): boolean {
  if (typeof window === 'undefined') return true
  if (window.parent !== window) return true
  if ('mpfDiagnostic' in window) return true
  return false
}

let cachedVisitorId = ''
function getVisitorId(): string {
  if (cachedVisitorId) return cachedVisitorId
  try {
    const existing = localStorage.getItem('mpf_vid')
    if (existing && existing.length >= 8) { cachedVisitorId = existing; return existing }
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

const payload = readPayload()
const liveOrigin = normalizeLiveOrigin(payload.live?.origin)
const productId = payload.live?.productId?.trim() || ''

function injectAnnouncementStyles() {
  if (document.getElementById('mpf-live-style')) return
  const style = document.createElement('style')
  style.id = 'mpf-live-style'
  style.textContent = `
    .live-announcement {
      margin: 14px 0; padding: 14px 16px; border-radius: 12px;
      border: 1px solid rgba(120,120,120,.22); background: rgba(255,255,255,.88);
      color: #222; text-align: left; font-size: 13px; line-height: 1.55;
    }
    .live-announcement[hidden] { display: none !important; }
    .live-announcement-badge {
      display: inline-block; padding: 2px 8px; border-radius: 999px;
      background: rgba(232,98,37,.12); color: #c2410c; font-size: 11px; font-weight: 600; margin-bottom: 6px;
    }
    .live-announcement-title { margin: 0 0 4px; font-size: 15px; font-weight: 700; }
    .live-announcement-body { margin: 0 0 10px; opacity: .82; }
    .live-announcement-actions { display: flex; flex-wrap: wrap; gap: 8px; }
    .live-announcement-link, .live-announcement-copy {
      display: inline-flex; align-items: center; justify-content: center;
      padding: 6px 12px; border-radius: 8px; font-size: 12px; font-weight: 600;
      text-decoration: none; cursor: pointer;
    }
    .live-announcement-link { background: #1c1b19; color: #fff; }
    .live-announcement-copy { background: #fff; color: #222; border: 1px solid rgba(0,0,0,.18); }
  `
  document.head?.append(style)
}

function track(event: 'open' | 'start' | 'complete', data?: { resultId?: string }) {
  if (!liveOrigin || !productId || isEmbeddedOrDiagnostic()) return
  if (event !== 'open' && event !== 'start' && event !== 'complete') return
  try {
    void fetch(`${liveOrigin}/api/public/products/${encodeURIComponent(productId)}/event`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: event,
        visitorId: getVisitorId(),
        ...(data?.resultId ? { resultId: String(data.resultId).slice(0, 80) } : {}),
      }),
      mode: 'cors',
      credentials: 'omit',
      keepalive: true,
    }).catch(() => {})
  } catch { /* Silent degradation offline */ }
}

// Generic passthrough room client (works with scripts/party-rooms.mjs kind='custom')
type RoomSession = {
  code: string
  playerId: string
  token: string
  joinUrl: string
  state: unknown
}
let session: RoomSession | null = null
let eventSource: EventSource | null = null
let pollTimer: number | undefined
const listeners = new Set<(state: unknown) => void>()

function notifyListeners(state: unknown) {
  if (session) session.state = state
  for (const fn of listeners) {
    try { fn(state) } catch { /* ignore listener errors */ }
  }
}

function stopSync() {
  if (eventSource) { try { eventSource.close() } catch {} eventSource = null }
  if (pollTimer !== undefined) { window.clearInterval(pollTimer); pollTimer = undefined }
}

function startPolling() {
  if (pollTimer !== undefined || !session || !liveOrigin) return
  pollTimer = window.setInterval(async () => {
    if (!session || !liveOrigin) { stopSync(); return }
    try {
      const res = await fetch(
        `${liveOrigin}/api/public/rooms/${session.code}/state?playerId=${encodeURIComponent(session.playerId)}&token=${encodeURIComponent(session.token)}`,
        { mode: 'cors', credentials: 'omit', cache: 'no-store' },
      )
      if (res.ok) notifyListeners(await res.json())
    } catch { /* silent retry */ }
  }, 2500)
}

function startSync() {
  stopSync()
  if (!session || !liveOrigin) return
  const streamUrl = `${liveOrigin}/api/public/rooms/${session.code}/stream?playerId=${encodeURIComponent(session.playerId)}&token=${encodeURIComponent(session.token)}`
  if (typeof EventSource === 'function') {
    try {
      const es = new EventSource(streamUrl)
      eventSource = es
      es.onmessage = ev => {
        try { notifyListeners(JSON.parse(ev.data)) } catch { /* ignore */ }
      }
      es.onerror = () => {
        try { es.close() } catch {}
        if (eventSource === es) eventSource = null
        startPolling()
      }
      return
    } catch { /* fall back to polling */ }
  }
  startPolling()
}

const roomApi = {
  async create(opts: { hostName?: string; title?: string; maxPlayers?: number; state?: Record<string, unknown> } = {}) {
    if (!liveOrigin) throw new Error('无法连接联机服务器，可先用单机模式。')
    try {
      const res = await fetch(`${liveOrigin}/api/public/rooms`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'custom',
          hostName: opts.hostName || '房主',
          title: opts.title || payload.info.name || '联机房间',
          productId,
          config: { maxPlayers: opts.maxPlayers || 12 },
          state: opts.state || {},
        }),
        mode: 'cors',
        credentials: 'omit',
      })
      if (!res.ok) throw new Error('创建联机房间失败，可先用单机模式。')
      const data = await res.json()
      session = { code: data.code, playerId: data.playerId, token: data.token, joinUrl: data.joinUrl, state: data.state }
      startSync()
      notifyListeners(data.state)
      return { ...data, qrSvg: renderQrSvg(data.joinUrl || '') }
    } catch {
      throw new Error('无法连接联机服务器，可先用单机模式。')
    }
  },
  async join(code: string, name: string) {
    if (!liveOrigin) throw new Error('无法连接联机服务器，可先用单机模式。')
    const cleanCode = String(code || '').trim()
    try {
      const res = await fetch(`${liveOrigin}/api/public/rooms/${encodeURIComponent(cleanCode)}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: String(name || '').trim() || '玩家' }),
        mode: 'cors',
        credentials: 'omit',
      })
      if (!res.ok) throw new Error('加入房间失败，请检查房间号。')
      const data = await res.json()
      session = { code: data.code, playerId: data.playerId, token: data.token, joinUrl: data.state?.joinUrl || '', state: data.state }
      startSync()
      notifyListeners(data.state)
      return data
    } catch {
      throw new Error('无法连接联机服务器，可先用单机模式。')
    }
  },
  async send(action: unknown) {
    if (!session || !liveOrigin) throw new Error('当前未加入联机房间。')
    const res = await fetch(`${liveOrigin}/api/public/rooms/${session.code}/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ playerId: session.playerId, token: session.token, type: 'send', payload: action }),
      mode: 'cors',
      credentials: 'omit',
    })
    if (!res.ok) throw new Error('发送房间消息失败。')
    const state = await res.json()
    notifyListeners(state)
    return state
  },
  async setState(stateObj: Record<string, unknown>) {
    if (!session || !liveOrigin) throw new Error('当前未加入联机房间。')
    const res = await fetch(`${liveOrigin}/api/public/rooms/${session.code}/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ playerId: session.playerId, token: session.token, type: 'set-state', state: stateObj }),
      mode: 'cors',
      credentials: 'omit',
    })
    if (!res.ok) throw new Error('同步房间状态失败。')
    const state = await res.json()
    notifyListeners(state)
    return state
  },
  onState(fn: (state: unknown) => void) {
    listeners.add(fn)
    if (session?.state) { try { fn(session.state) } catch {} }
    return () => { listeners.delete(fn) }
  },
  async leave() {
    const active = session
    stopSync()
    session = null
    if (!active || !liveOrigin) return
    try {
      await fetch(`${liveOrigin}/api/public/rooms/${active.code}/action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playerId: active.playerId, token: active.token, type: 'leave' }),
        mode: 'cors',
        credentials: 'omit',
        keepalive: true,
      }).catch(() => {})
    } catch { /* ignore */ }
  },
  qrSvg: (url: string) => renderQrSvg(url),
}

// Expose window.MPF globally before custom user scripts run
;(window as unknown as Record<string, unknown>).MPF = {
  config: payload,
  track,
  mountAnnouncement: (el: HTMLElement | string) => {
    injectAnnouncementStyles()
    const target = typeof el === 'string' ? document.querySelector<HTMLElement>(el) : el
    if (target) mountAnnouncement(target)
  },
  online: Boolean(liveOrigin && productId),
  room: roomApi,
}

// Initialize live ops (open event + remote announcement/overrides)
initLiveOps(payload)

// Bridge workbench preview & screenshot postMessages -> window.GYY or [data-gyy-page]
const commandToPage: Record<string, 'start' | 'rules' | 'play' | 'result'> = {
  'mpf:reset': 'start',
  'mpf:content': 'rules',
  'mpf:choice': 'play',
  'mpf:result': 'result',
}

function fallbackSwitchPage(pageName: string) {
  const nodes = [...document.querySelectorAll<HTMLElement>('[data-gyy-page]')]
  if (!nodes.length) return false
  const target = nodes.find(el => el.getAttribute('data-gyy-page') === pageName)
  if (!target) return false
  for (const el of nodes) {
    const active = el === target
    el.classList.toggle('active', active)
    el.style.display = active ? 'block' : 'none'
    el.hidden = !active
  }
  window.scrollTo(0, 0)
  return true
}

window.addEventListener('message', event => {
  if (event.source !== window.parent && event.source !== window) return
  if (typeof event.data !== 'string') return
  const targetPage = commandToPage[event.data]
  if (!targetPage) return
  const gyy = (window as unknown as { GYY?: { goto?: (p: string) => void; demo?: () => void } }).GYY
  try {
    if (targetPage === 'result' && typeof gyy?.demo === 'function') {
      gyy.demo()
      return
    }
    if (typeof gyy?.goto === 'function') {
      gyy.goto(targetPage)
      return
    }
  } catch { /* fallback below */ }
  fallbackSwitchPage(targetPage)
})
