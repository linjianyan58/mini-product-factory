import { StrictMode, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowRight, Check, ChevronDown, ChevronLeft, ChevronRight, Coins, Copy, Download, ExternalLink, ImagePlus,
  KeyRound, LogOut, Play, ReceiptText, RefreshCw, Search, Share2, ShieldCheck,
  Smartphone, Sparkles, User, X, Zap, ZoomIn,
} from 'lucide-react'
import { safeHttpUrl } from './core/live'
import './shop.css'

type ShopItem = {
  id: string
  productCode?: string
  engineId: string
  name: string
  subtitle: string
  description: string
  cover: string
  preview?: string
  gallery?: string[]
  selling?: string
  scenarios?: string
  instructions?: string
  delivery?: string
  notices?: string
  faq?: string
  price: string
  originalPrice: string
  badge: string
  buyUrl: string
  buyLabel: string
  pointsCost?: number
}

type ShopUser = {
  id: string
  username: string
  nickname: string
  points: number
}

type OwnedProduct = {
  productId: string
  acquiredAt: string
  source: string
  playUrl: string
  shareToken: string
  shareFirstClickedAt: string
  shareExpiresAt: string
}

type GuestChoiceResult = {
  filename: string
  html: string
  claimCode: string
  remainingPoints: number
  repeat: boolean
}

const detailSections: {
  key: keyof Pick<ShopItem, 'selling' | 'scenarios' | 'instructions' | 'delivery' | 'notices' | 'faq'>
  label: string
}[] = [
  { key: 'selling', label: '核心卖点' },
  { key: 'scenarios', label: '适用场景' },
  { key: 'instructions', label: '使用说明' },
  { key: 'delivery', label: '交付说明' },
  { key: 'notices', label: '注意事项' },
  { key: 'faq', label: '售后 FAQ' },
]

type ShopResponse = {
  shopTitle: string
  shopSubtitle: string
  contactLabel: string
  contactValue: string
  defaultBuyUrl?: string
  items: ShopItem[]
}

const XHS_NAME = '怪有用'
const XHS_ID = '26116966114'

function triggerHtmlDownload(html: string, fileName: string) {
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName.endsWith('.html') ? fileName : `${fileName}.html`
  document.body.append(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1500)
}

function formatShareExpiry(iso?: string): string {
  if (!iso) return '好友首次点开后 3 天内有效'
  const ts = Date.parse(iso)
  if (!Number.isFinite(ts)) return '3 天内有效'
  if (ts <= Date.now()) return '已过期，可点击重新生成'
  const d = new Date(ts)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `有效期至 ${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

const engineLabels: Record<string, string> = {
  quiz: '互动测试',
  story: '互动剧情',
  utility: '实用工具',
  party: '聚会小游戏',
  custom: '定制互动',
}

function compressOrderScreenshot(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('无法读取截图文件。'))
    reader.onload = () => {
      const img = new Image()
      img.onerror = () => reject(new Error('图片格式无效，请上传 JPG 或 PNG 截图。'))
      img.onload = () => {
        const maxSide = 1280
        const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1))
        const w = Math.max(1, Math.round(img.width * scale))
        const h = Math.max(1, Math.round(img.height * scale))
        const canvas = document.createElement('canvas')
        canvas.width = w
        canvas.height = h
        const ctx = canvas.getContext('2d')
        if (!ctx) return reject(new Error('浏览器不支持图片处理。'))
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(0, 0, w, h)
        ctx.drawImage(img, 0, 0, w, h)
        resolve(canvas.toDataURL('image/jpeg', 0.82))
      }
      img.src = String(reader.result || '')
    }
    reader.readAsDataURL(file)
  })
}

const isShopImage = (src?: string) => Boolean(src && /^(?:data:image\/(?:png|jpeg|webp|gif|avif);base64,|https?:\/\/|\/api\/public\/shop\/image\/)/i.test(src))

function ShopImage({ src, alt, className, eager = false }: { src: string; alt: string; className?: string; eager?: boolean }) {
  const [loaded, setLoaded] = useState(false)
  return (
    <div className={`shop-media-frame ${loaded ? 'is-loaded' : ''} ${className ?? ''}`}>
      <img
        src={src}
        alt={alt}
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        onLoad={() => setLoaded(true)}
        onError={() => setLoaded(true)}
      />
    </div>
  )
}

function ShopGallery({ images, alt, onZoom }: { images: string[]; alt: string; onZoom: (index: number) => void }) {
  const trackRef = useRef<HTMLDivElement>(null)
  const [active, setActive] = useState(0)

  useEffect(() => {
    setActive(0)
    if (trackRef.current) trackRef.current.scrollLeft = 0
  }, [images.join('|')])

  if (!images.length) return null

  function goTo(index: number) {
    const el = trackRef.current
    if (!el) return
    const next = Math.max(0, Math.min(images.length - 1, index))
    setActive(next)
    el.scrollTo({ left: next * el.clientWidth, behavior: 'smooth' })
  }

  function handleScroll() {
    const el = trackRef.current
    if (!el || !el.clientWidth) return
    const idx = Math.round(el.scrollLeft / el.clientWidth)
    if (idx !== active && idx >= 0 && idx < images.length) setActive(idx)
  }

  return (
    <div className="shop-gallery">
      <div className="shop-gallery-track" ref={trackRef} onScroll={handleScroll}>
        {images.map((src, idx) => (
          <button
            key={`${src}-${idx}`}
            type="button"
            className="shop-gallery-slide"
            aria-label={`查看大图 ${idx + 1} / ${images.length}`}
            onClick={() => onZoom(idx)}
          >
            <img src={src} alt={`${alt} 宣传图 ${idx + 1}`} loading={idx === 0 ? 'eager' : 'lazy'} decoding="async" />
          </button>
        ))}
      </div>

      {images.length > 1 && (
        <>
          <button
            type="button"
            className="shop-gallery-nav prev"
            aria-label="上一张宣传图"
            disabled={active <= 0}
            onClick={() => goTo(active - 1)}
          >
            <ChevronLeft size={18} />
          </button>
          <button
            type="button"
            className="shop-gallery-nav next"
            aria-label="下一张宣传图"
            disabled={active >= images.length - 1}
            onClick={() => goTo(active + 1)}
          >
            <ChevronRight size={18} />
          </button>
        </>
      )}

      <div className="shop-gallery-hud">
        <span className="shop-gallery-zoom-hint"><ZoomIn size={12} />点击看大图</span>
        {images.length > 1 && <span className="shop-gallery-counter">{active + 1} / {images.length}</span>}
      </div>

      {images.length > 1 && (
        <div className="shop-gallery-dots" aria-label="宣传图指示器">
          {images.map((_, idx) => (
            <button
              key={idx}
              type="button"
              className={`shop-gallery-dot${idx === active ? ' active' : ''}`}
              aria-label={`切换到第 ${idx + 1} 张`}
              onClick={() => goTo(idx)}
            />
          ))}
        </div>
      )}
    </div>
  )
}

function ShopLightbox({ images, initialIndex, alt, onClose }: { images: string[]; initialIndex: number; alt: string; onClose: () => void }) {
  const trackRef = useRef<HTMLDivElement>(null)
  const [active, setActive] = useState(initialIndex)

  useEffect(() => {
    const el = trackRef.current
    if (!el) return
    const jump = () => {
      el.scrollLeft = initialIndex * el.clientWidth
      setActive(initialIndex)
    }
    jump()
    const raf = window.requestAnimationFrame(jump)
    return () => window.cancelAnimationFrame(raf)
  }, [initialIndex, images.join('|')])

  function goTo(index: number) {
    const el = trackRef.current
    if (!el) return
    const next = Math.max(0, Math.min(images.length - 1, index))
    setActive(next)
    el.scrollTo({ left: next * el.clientWidth, behavior: 'smooth' })
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
      else if (event.key === 'ArrowLeft') goTo(active - 1)
      else if (event.key === 'ArrowRight') goTo(active + 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active, images.length])

  function handleScroll() {
    const el = trackRef.current
    if (!el || !el.clientWidth) return
    const idx = Math.round(el.scrollLeft / el.clientWidth)
    if (idx !== active && idx >= 0 && idx < images.length) setActive(idx)
  }

  return (
    <div
      className="shop-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label="宣传图大图预览"
      onClick={event => { if (event.target === event.currentTarget) onClose() }}
    >
      <div className="shop-lightbox-top">
        <span>{active + 1} / {images.length}</span>
        <button type="button" className="shop-lightbox-close" aria-label="关闭大图" onClick={onClose}>
          <X size={20} />
        </button>
      </div>
      <div className="shop-lightbox-stage">
        {images.length > 1 && (
          <button
            type="button"
            className="shop-lightbox-nav prev"
            aria-label="上一张"
            disabled={active <= 0}
            onClick={() => goTo(active - 1)}
          >
            <ChevronLeft size={24} />
          </button>
        )}
        <div className="shop-lightbox-track" ref={trackRef} onScroll={handleScroll}>
          {images.map((src, idx) => (
            <div
              key={`${src}-${idx}`}
              className="shop-lightbox-slide"
              onClick={event => { if (event.target === event.currentTarget) onClose() }}
            >
              <img src={src} alt={`${alt} 大图 ${idx + 1}`} decoding="async" />
            </div>
          ))}
        </div>
        {images.length > 1 && (
          <button
            type="button"
            className="shop-lightbox-nav next"
            aria-label="下一张"
            disabled={active >= images.length - 1}
            onClick={() => goTo(active + 1)}
          >
            <ChevronRight size={24} />
          </button>
        )}
      </div>
      {images.length > 1 && (
        <div className="shop-lightbox-dots" aria-label="大图指示器">
          {images.map((_, idx) => (
            <button
              key={idx}
              type="button"
              className={`shop-lightbox-dot${idx === active ? ' active' : ''}`}
              aria-label={`切换到第 ${idx + 1} 张`}
              onClick={() => goTo(idx)}
            />
          ))}
        </div>
      )}
    </div>
  )
}

function ShopApp() {
  const [data, setData] = useState<ShopResponse>()
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [engine, setEngine] = useState('')
  const [selected, setSelected] = useState<ShopItem>()
  const [lightbox, setLightbox] = useState<{ images: string[]; index: number; alt: string } | null>(null)
  const [toast, setToast] = useState('')

  // User account state
  const [user, setUser] = useState<ShopUser | null>(null)
  const [owned, setOwned] = useState<OwnedProduct[]>([])
  const [authModal, setAuthModal] = useState<'login' | 'register' | null>(null)
  const [authUsername, setAuthUsername] = useState('')
  const [authPassword, setAuthPassword] = useState('')
  const [authNickname, setAuthNickname] = useState('')
  const [authBusy, setAuthBusy] = useState(false)
  const [authError, setAuthError] = useState('')
  const [pendingClaimCode, setPendingClaimCode] = useState('')

  // User center drawer
  const [centerOpen, setCenterOpen] = useState(false)
  const [topupCode, setTopupCode] = useState('')
  const [topupBusy, setTopupBusy] = useState(false)
  const [topupError, setTopupError] = useState('')
  const [balancePayBusy, setBalancePayBusy] = useState(false)
  const [shareBusyId, setShareBusyId] = useState('')

  // Modal unified verify panel ('xhs' | 'points' | null)
  const [verifyTab, setVerifyTab] = useState<'xhs' | 'points' | null>(null)
  const [redeemCode, setRedeemCode] = useState('')
  const [redeemBusy, setRedeemBusy] = useState(false)
  const [redeemError, setRedeemError] = useState('')
  const [redeemAccountOk, setRedeemAccountOk] = useState<{ playUrl: string; message: string }>()
  const [guestChoice, setGuestChoice] = useState<GuestChoiceResult>()

  // Xiaohongshu order verification state
  const [xhsOrderNo, setXhsOrderNo] = useState('')
  const [xhsScreenshot, setXhsScreenshot] = useState('')
  const [xhsBusy, setXhsBusy] = useState(false)
  const [xhsError, setXhsError] = useState('')
  const [pendingOpenXhs, setPendingOpenXhs] = useState(false)
  const [balancePulse, setBalancePulse] = useState(false)

  const toastTimer = useRef<number>()
  const redeemInputRef = useRef<HTMLInputElement>(null)
  const xhsFileInputRef = useRef<HTMLInputElement>(null)

  const ownedMap = new Map(owned.map(p => [p.productId, p]))

  function showToast(msg: string) {
    setToast(msg)
    if (toastTimer.current) window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(''), 2400)
  }

  async function copyTextWithToast(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value)
      showToast(label)
    } catch {
      showToast(`请手动复制：${value}`)
    }
  }

  function openItem(item: ShopItem) {
    setSelected(item)
    setVerifyTab(null)
    setRedeemError('')
    setRedeemAccountOk(undefined)
    setGuestChoice(undefined)
    setXhsOrderNo('')
    setXhsScreenshot('')
    setXhsError('')
  }

  function closeModal() {
    setSelected(undefined)
  }

  function openAuth(mode: 'login' | 'register', pendingCode = '') {
    setAuthModal(mode)
    setAuthError('')
    setPendingClaimCode(pendingCode)
  }

  useEffect(() => {
    const anyOpen = Boolean(selected || authModal || centerOpen || lightbox)
    if (!anyOpen) return
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (event: KeyboardEvent) => {
      if (lightbox) return
      if (event.key === 'Escape') {
        if (authModal) setAuthModal(null)
        else if (centerOpen) setCenterOpen(false)
        else if (selected) closeModal()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prevOverflow
      window.removeEventListener('keydown', onKey)
    }
  }, [selected, authModal, centerOpen, lightbox])

  useEffect(() => {
    if (verifyTab === 'points') {
      window.setTimeout(() => redeemInputRef.current?.focus(), 80)
    }
  }, [verifyTab])

  useEffect(() => {
    const controller = new AbortController()
    fetch('/api/public/shop', { signal: controller.signal })
      .then(async res => {
        if (!res.ok) throw new Error('暂无法加载产品列表，请稍后刷新。')
        return res.json() as Promise<ShopResponse>
      })
      .then(payload => {
        setData(payload)
        if (payload.shopTitle) document.title = payload.shopTitle
        const params = new URLSearchParams(window.location.search)
        const targetId = params.get('product')
        if (targetId) {
          const found = payload.items.find(it => it.id === targetId)
          if (found) setSelected(found)
        }
      })
      .catch(cause => {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : '加载失败。')
      })

    fetch('/api/public/shop/auth/me', { signal: controller.signal, credentials: 'same-origin' })
      .then(res => res.ok ? res.json() : null)
      .then((me: { user: ShopUser | null; products?: OwnedProduct[] } | null) => {
        if (me?.user) {
          setUser(me.user)
          setOwned(me.products ?? [])
        }
      })
      .catch(() => {})

    return () => controller.abort()
  }, [])

  async function claimCodeDirect(code: string) {
    const res = await fetch('/api/public/shop/claim', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ code }),
    })
    const payload = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(typeof payload.error === 'string' ? payload.error : '激活失败，请检查校验码。')
    if (Array.isArray(payload.products)) setOwned(payload.products)
    return payload as { productId: string; playUrl: string; alreadyOwned?: boolean }
  }

  async function submitAuth(event: React.FormEvent) {
    event.preventDefault()
    if (!authModal) return
    setAuthBusy(true)
    setAuthError('')
    try {
      const endpoint = authModal === 'register' ? '/api/public/shop/auth/register' : '/api/public/shop/auth/login'
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          username: authUsername.trim(),
          password: authPassword,
          ...(authModal === 'register' && authNickname.trim() ? { nickname: authNickname.trim() } : {}),
        }),
      })
      const payload = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(typeof payload.error === 'string' ? payload.error : '登录失败，请重试。')
      setUser(payload.user)
      setOwned(payload.products ?? [])
      const codeToClaim = pendingClaimCode
      const shouldOpenXhs = pendingOpenXhs
      setAuthModal(null)
      setAuthPassword('')
      setPendingClaimCode('')
      setPendingOpenXhs(false)

      if (shouldOpenXhs) {
        setVerifyTab('xhs')
        setXhsError('')
        showToast('已登录，请填写小红书订单号并上传截图')
      } else if (codeToClaim) {
        try {
          const claimed = await claimCodeDirect(codeToClaim)
          setGuestChoice(undefined)
          setRedeemCode('')
          setVerifyTab(null)
          setRedeemAccountOk({ playUrl: claimed.playUrl, message: '已登录并成功将产品存入您的账号！' })
          showToast('登录成功，产品已存入「我的产品库」')
        } catch (err) {
          showToast(err instanceof Error ? err.message : '已登录，请在个人中心重新输入校验码')
        }
      } else {
        showToast(authModal === 'register' ? '注册成功，已自动登录' : '欢迎回来')
      }
    } catch (cause) {
      setAuthError(cause instanceof Error ? cause.message : '操作失败，请稍后重试。')
    } finally {
      setAuthBusy(false)
    }
  }

  async function handleLogout() {
    await fetch('/api/public/shop/auth/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => {})
    setUser(null)
    setOwned([])
    setCenterOpen(false)
    showToast('已退出登录')
  }

  async function submitTopup(event: React.FormEvent) {
    event.preventDefault()
    const code = topupCode.trim()
    if (!code) { setTopupError('请输入通用点数卡密。'); return }
    setTopupBusy(true)
    setTopupError('')
    try {
      const res = await fetch('/api/public/shop/topup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ code }),
      })
      const payload = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(typeof payload.error === 'string' ? payload.error : '充值失败，请检查卡密。')
      setUser(prev => prev ? { ...prev, points: Number(payload.points ?? prev.points) } : prev)
      setTopupCode('')
      setBalancePulse(true)
      window.setTimeout(() => setBalancePulse(false), 600)
      showToast(`成功充值 ${payload.addedPoints} 点！当前余额 ${payload.points} 点`)
    } catch (cause) {
      setTopupError(cause instanceof Error ? cause.message : '充值失败，请稍后重试。')
    } finally {
      setTopupBusy(false)
    }
  }

  async function handleBalanceUnlock(item: ShopItem) {
    setBalancePayBusy(true)
    setRedeemError('')
    try {
      const res = await fetch('/api/public/shop/unlock-with-points', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ productId: item.id }),
      })
      const payload = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(typeof payload.error === 'string' ? payload.error : '余额支付失败。')
      setUser(prev => prev ? { ...prev, points: Number(payload.points ?? prev.points) } : prev)
      if (Array.isArray(payload.products)) setOwned(payload.products)
      showToast(`已消耗 ${payload.cost ?? (item.pointsCost ?? 1)} 点开通「${item.name}」（余额 ${payload.points} 点）`)
    } catch (cause) {
      showToast(cause instanceof Error ? cause.message : '余额支付失败')
    } finally {
      setBalancePayBusy(false)
    }
  }

  async function handleShareProduct(productId: string, refresh = false) {
    setShareBusyId(productId)
    try {
      const res = await fetch('/api/public/shop/share', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ productId, refresh }),
      })
      const payload = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(typeof payload.error === 'string' ? payload.error : '生成分享链接失败。')
      if (Array.isArray(payload.products)) setOwned(payload.products)
      const shareUrl = String(payload.shareUrl || `${window.location.origin}/s/${payload.token}`)
      await copyTextWithToast(shareUrl, refresh ? '已生成新分享链接并复制（好友首次点开起 3 天有效）' : '已复制分享链接！发给朋友即可免登录体验（3天有效）')
    } catch (cause) {
      showToast(cause instanceof Error ? cause.message : '生成分享链接失败')
    } finally {
      setShareBusyId('')
    }
  }

  async function submitXhsOrder(item: ShopItem) {
    const orderNo = xhsOrderNo.trim()
    if (!orderNo || orderNo.length < 8) { setXhsError('请填写完整的小红书订单编号。'); return }
    if (!xhsScreenshot) { setXhsError('请上传小红书订单详情截图。'); return }
    setXhsBusy(true)
    setXhsError('')
    try {
      const res = await fetch('/api/public/shop/xhs-verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ productId: item.id, orderNo, screenshot: xhsScreenshot }),
      })
      const payload = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(typeof payload.error === 'string' ? payload.error : '订单核验失败，请检查订单号和截图。')
      if (Array.isArray(payload.products)) setOwned(payload.products)
      setVerifyTab(null)
      setXhsOrderNo('')
      setXhsScreenshot('')
      showToast('小红书订单核验通过！产品已存入您的账号')
    } catch (cause) {
      setXhsError(cause instanceof Error ? cause.message : '核验失败，请稍后重试。')
    } finally {
      setXhsBusy(false)
    }
  }

  async function submitRedeem(item: ShopItem) {
    const code = redeemCode.trim()
    if (!code) { setRedeemError('请输入校验码或卡密。'); return }
    setRedeemBusy(true)
    setRedeemError('')
    setRedeemAccountOk(undefined)
    setGuestChoice(undefined)
    try {
      const res = await fetch('/api/public/shop/redeem', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ code, productId: item.id }),
      })
      const payload = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(typeof payload.error === 'string' ? payload.error : '兑换失败，请检查校验码或卡密。')

      if (payload.needLogin) {
        openAuth('register', String(payload.code || code))
        return
      }

      if (payload.mode === 'account') {
        if (Array.isArray(payload.products)) setOwned(payload.products)
        const extra = typeof payload.remainingPoints === 'number' ? `（卡密剩余 ${payload.remainingPoints} 点）` : ''
        setRedeemAccountOk({
          playUrl: String(payload.playUrl || `/play/${encodeURIComponent(item.id)}`),
          message: `已存入您的账号「我的产品库」${extra}`,
        })
        setRedeemCode('')
        showToast('产品已存入账号，可直接在线玩')
        return
      }

      if (payload.mode === 'guest_choice') {
        setGuestChoice({
          filename: String(payload.filename || `${item.name || '数字产品'}.html`),
          html: String(payload.html || ''),
          claimCode: String(payload.claimCode || ''),
          remainingPoints: Number(payload.remainingPoints ?? 0),
          repeat: Boolean(payload.repeat),
        })
        showToast('点数兑换成功，请选择直接下载或导入账号')
      }
    } catch (cause) {
      setRedeemError(cause instanceof Error ? cause.message : '兑换失败，请稍后重试。')
    } finally {
      setRedeemBusy(false)
    }
  }

  const items = data?.items ?? []
  const itemsById = new Map(items.map(it => [it.id, it]))
  const search = query.trim().toLowerCase()
  const visible = items.filter(item =>
    (!engine || item.engineId === engine) &&
    (!search || [item.productCode ?? '', item.name, item.subtitle, item.description, item.selling ?? '', item.badge].some(text => text.toLowerCase().includes(search))),
  )

  const engineCounts = items.reduce<Record<string, number>>((acc, item) => {
    acc[item.engineId] = (acc[item.engineId] ?? 0) + 1
    return acc
  }, {})

  const globalBuyUrl = safeHttpUrl(data?.defaultBuyUrl)
  const selectedBuyUrl = selected ? safeHttpUrl(selected.buyUrl || data?.defaultBuyUrl) : ''
  const selectedBuyLabel = selected?.buyLabel && selected.buyLabel !== '前往小红书购买' ? selected.buyLabel : '点击购买卡密'
  const selectedOwned = selected ? ownedMap.get(selected.id) : undefined

  return (
    <div className="shop-shell">
      <div className="shop-ambient" aria-hidden="true" />
      <main className="shop-page">
        <div className="shop-topbar">
          <div className="shop-topbar-brand">
            <Sparkles size={16} />
            <span>{XHS_NAME} · 数字产品馆</span>
          </div>
          <div className="shop-topbar-actions">
            {user ? (
              <>
                <button type="button" className="shop-btn solid compact" onClick={() => { setCenterOpen(true); setTopupError('') }}>
                  <User size={14} />我的产品库（{owned.length}）· {user.points} 点
                </button>
              </>
            ) : (
              <>
                <button type="button" className="shop-btn compact" onClick={() => openAuth('login')}>
                  <User size={14} />登录
                </button>
                <button type="button" className="shop-btn solid compact" onClick={() => openAuth('register')}>
                  免费注册
                </button>
              </>
            )}
          </div>
        </div>

        <header className="shop-hero">
          <div className="shop-hero-main">
            <div className="shop-hero-eyebrow">
              <span className="shop-brand-pill"><Sparkles size={13} />{XHS_NAME} · 原创数字互动</span>
              {data && <span className="shop-count-pill">已精选上架 {items.length} 款</span>}
            </div>
            <h1>{data?.shopTitle || '数字产品展示馆'}</h1>
            <p className="shop-hero-sub">{data?.shopSubtitle || '精选互动测试、分支剧情、聚会小游戏与轻量工具，激活后永久在线畅玩，还可一键分享给朋友免费体验。'}</p>
            <div className="shop-perks" aria-label="产品特性">
              <span><Zap size={14} />校验码存入账号在线玩</span>
              <span><Share2 size={14} />一键分享朋友 3 天免费玩</span>
              <span><Smartphone size={14} />手机微信点开即用</span>
              <span><ShieldCheck size={14} />免下载无广告</span>
            </div>
          </div>

          <aside className="shop-hero-aside">
            <div className="shop-aside-card">
              <div className="shop-aside-head">
                <span className="shop-aside-tag">小红书官方</span>
                <strong>搜「{XHS_NAME}」</strong>
              </div>
              <p className="shop-aside-desc">新品首发、玩法合集与售后答疑</p>
              <div className="shop-aside-actions">
                <button
                  type="button"
                  className="shop-btn ghost"
                  onClick={() => void copyTextWithToast(XHS_ID, `已复制小红书号 ${XHS_ID}`)}
                >
                  <Copy size={14} />复制号 {XHS_ID}
                </button>
                {globalBuyUrl && (
                  <a className="shop-btn solid" href={globalBuyUrl} target="_blank" rel="noopener noreferrer">
                    <ExternalLink size={14} />购买卡密
                  </a>
                )}
              </div>
              {data?.contactValue && (
                <button
                  type="button"
                  className="shop-aside-contact"
                  onClick={() => void copyTextWithToast(data.contactValue, `已复制${data.contactLabel || '联系方式'}`)}
                >
                  <span>{data.contactLabel || '咨询方式'}：{data.contactValue}</span>
                  <Copy size={13} />
                </button>
              )}
            </div>
          </aside>
        </header>

        <div className="shop-toolbar-wrap">
          <div className="shop-toolbar">
            <nav className="shop-tabs" aria-label="产品类型筛选">
              <button type="button" className="shop-tab" aria-pressed={engine === ''} onClick={() => setEngine('')}>
                <span>全部</span>
                {data && <em className="shop-tab-num">{items.length}</em>}
              </button>
              {Object.entries(engineLabels).map(([id, label]) => {
                const count = engineCounts[id] ?? 0
                if (data && count === 0 && engine !== id) return null
                return (
                  <button key={id} type="button" className="shop-tab" aria-pressed={engine === id} onClick={() => setEngine(id)}>
                    <span>{label}</span>
                    {data && <em className="shop-tab-num">{count}</em>}
                  </button>
                )
              })}
            </nav>
            <label className="shop-search">
              <Search size={15} aria-hidden="true" />
              <input
                type="search"
                aria-label="搜索数字产品"
                placeholder="搜索编号（如 P001）、产品名或关键词…"
                value={query}
                onChange={event => setQuery(event.target.value)}
              />
              {query && (
                <button type="button" className="shop-search-clear" aria-label="清空搜索" onClick={() => setQuery('')}>
                  <X size={13} />
                </button>
              )}
            </label>
          </div>
        </div>

        {error ? (
          <div className="shop-empty" role="alert">
            <p>{error}</p>
            <button type="button" className="shop-btn solid" onClick={() => window.location.reload()}>重新加载</button>
          </div>
        ) : !data ? (
          <section className="shop-grid" aria-label="正在加载产品" aria-busy="true">
            {Array.from({ length: 6 }, (_, idx) => (
              <div key={idx} className="shop-card shop-skeleton">
                <div className="shop-skel-cover" />
                <div className="shop-card-body">
                  <div className="shop-skel-line short" />
                  <div className="shop-skel-line title" />
                  <div className="shop-skel-line" />
                  <div className="shop-skel-foot" />
                </div>
              </div>
            ))}
          </section>
        ) : visible.length === 0 ? (
          <div className="shop-empty">
            <p>没有找到符合条件的上架产品</p>
            {(query || engine) && (
              <button type="button" className="shop-btn" onClick={() => { setQuery(''); setEngine('') }}>
                查看全部 {items.length} 款产品
              </button>
            )}
          </div>
        ) : (
          <section className="shop-grid" aria-label="产品列表">
            {visible.map((item, idx) => {
              const isOwned = ownedMap.has(item.id)
              return (
                <article
                  key={item.id}
                  className="shop-card"
                  style={{ '--i': Math.min(idx, 8) } as React.CSSProperties}
                  role="button"
                  tabIndex={0}
                  onClick={() => openItem(item)}
                  onKeyDown={event => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      openItem(item)
                    }
                  }}
                >
                  <div className="shop-card-media">
                    {isShopImage(item.cover)
                      ? <ShopImage src={item.cover} alt={item.name} eager={idx < 3} />
                      : <div className="shop-cover-empty"><Sparkles size={22} /><span>原创数字互动</span></div>}
                    <div className="shop-card-tags">
                      {isOwned
                        ? <span className="shop-badge owned"><Check size={11} />已拥有</span>
                        : item.productCode
                          ? <span className="shop-badge code">{item.productCode}</span>
                          : item.badge && <span className="shop-badge">{item.badge}</span>}
                      <span className="shop-kind-pill">{engineLabels[item.engineId] ?? '互动作品'}</span>
                    </div>
                  </div>
                  <div className="shop-card-body">
                    <h2>{item.productCode && <span className="shop-code-tag desktop-only">{item.productCode}</span>}{item.name || '未命名产品'}</h2>
                    {item.subtitle && <p className="shop-card-sub">{item.subtitle}</p>}
                    <div className="shop-card-foot">
                      <div className="shop-price-wrap">
                        <div className="shop-price">
                          {item.price ? <><em>¥</em><strong>{item.price}</strong></> : <strong>精选</strong>}
                          {item.originalPrice && <del>¥{item.originalPrice}</del>}
                        </div>
                        <span className="shop-card-points">{isOwned ? '已存入账号' : `${item.pointsCost ?? 1} 点卡密`}</span>
                      </div>
                      <span className={`shop-card-cta${isOwned ? ' owned' : ''}`}>
                        {isOwned ? <>去玩 <Play size={12} /></> : <><span className="cta-label">查看获取</span><span className="cta-mobile">{item.pointsCost ?? 1}点</span> <ArrowRight size={13} /></>}
                      </span>
                    </div>
                  </div>
                </article>
              )
            })}
          </section>
        )}

        <footer className="shop-footer">
          <span>{data?.shopTitle || '数字产品展示馆'} · 激活后永久在线畅玩</span>
          <button type="button" className="shop-footer-xhs" onClick={() => void copyTextWithToast(XHS_ID, `已复制小红书号 ${XHS_ID}`)}>
            小红书搜「{XHS_NAME}」 · {XHS_ID}
          </button>
        </footer>
      </main>

      {/* Product Detail Modal */}
      {selected && (
        <div
          className="shop-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="shop-modal-title"
          onClick={event => { if (event.target === event.currentTarget) closeModal() }}
        >
          <div className="shop-modal">
            <div className="shop-modal-grabber" aria-hidden="true" />
            <div className="shop-modal-head">
              <div className="shop-modal-title-wrap">
                <div className="shop-card-meta">
                  {selected.productCode && <span className="shop-code-tag">{selected.productCode}</span>}
                  {selectedOwned && <span className="shop-badge inline owned">已拥有</span>}
                  {!selectedOwned && selected.badge && <span className="shop-badge inline">{selected.badge}</span>}
                  <span className="shop-kind-pill inline">{engineLabels[selected.engineId] ?? '互动作品'}</span>
                  <span className="shop-points-pill">需 {selected.pointsCost ?? 1} 点</span>
                </div>
                <h2 id="shop-modal-title">{selected.name}</h2>
              </div>
              <button type="button" className="shop-close-btn" aria-label="关闭详情" onClick={closeModal}>
                <X size={18} />
              </button>
            </div>

            <div className="shop-modal-scroll">
              {(() => {
                const imgs = (selected.gallery && selected.gallery.length > 0
                  ? selected.gallery
                  : [selected.cover, selected.preview].filter((u): u is string => Boolean(u))
                ).filter(isShopImage)
                if (!imgs.length) return null
                return (
                  <ShopGallery
                    images={imgs}
                    alt={selected.name}
                    onZoom={index => setLightbox({ images: imgs, index, alt: selected.name })}
                  />
                )
              })()}
              {selected.subtitle && <p className="shop-modal-sub">{selected.subtitle}</p>}
              {selected.description && <p className="shop-modal-desc">{selected.description}</p>}
              {detailSections.some(({ key }) => Boolean(selected[key]?.trim())) && (
                <div className="shop-modal-sections">
                  {detailSections.map(({ key, label }, i) => {
                    const text = selected[key]?.trim()
                    if (!text) return null
                    return (
                      <details key={key} className="shop-modal-section" open={i < 2}>
                        <summary>
                          <span>{label}</span>
                          <ChevronDown size={15} className="shop-chevron" />
                        </summary>
                        <p>{text}</p>
                      </details>
                    )
                  })}
                </div>
              )}
            </div>

            <div className="shop-modal-dock">
              {selectedOwned ? (
                <div className="shop-get-options">
                  <div className="shop-dock-action-row">
                    <a className="shop-btn solid" href={selectedOwned.playUrl} target="_blank" rel="noopener noreferrer">
                      <Play size={15} />立即在线玩
                    </a>
                    <button
                      type="button"
                      className="shop-btn"
                      disabled={shareBusyId === selected.id}
                      onClick={() => void handleShareProduct(selected.id, false)}
                    >
                      <Share2 size={15} />
                      {shareBusyId === selected.id ? '生成中…' : '分享朋友(3天)'}
                    </button>
                    {selectedOwned.shareToken && (
                      <button
                        type="button"
                        className="shop-btn icon-only"
                        title="刷新新的 3 天分享链接"
                        aria-label="刷新分享链接"
                        disabled={shareBusyId === selected.id}
                        onClick={() => void handleShareProduct(selected.id, true)}
                      >
                        <RefreshCw size={15} />
                      </button>
                    )}
                  </div>
                  {selectedOwned.shareToken && (
                    <p className="shop-share-meta">当前分享链接：{formatShareExpiry(selectedOwned.shareExpiresAt)}</p>
                  )}
                </div>
              ) : (
                <div className="shop-get-options">
                  {verifyTab && (
                    <div className="shop-verify-drawer">
                      <div className="shop-verify-tabs" role="tablist">
                        <button
                          type="button"
                          role="tab"
                          aria-selected={verifyTab === 'xhs'}
                          className={`shop-verify-tab${verifyTab === 'xhs' ? ' active' : ''}`}
                          onClick={() => {
                            if (!user) { setPendingOpenXhs(true); openAuth('register'); return }
                            setVerifyTab('xhs'); setXhsError('')
                          }}
                        >
                          <ReceiptText size={13} />小红书订单+截图
                        </button>
                        <button
                          type="button"
                          role="tab"
                          aria-selected={verifyTab === 'points'}
                          className={`shop-verify-tab${verifyTab === 'points' ? ' active' : ''}`}
                          onClick={() => { setVerifyTab('points'); setRedeemError('') }}
                        >
                          <KeyRound size={13} />通用点数卡密
                        </button>
                        <button type="button" className="shop-verify-close" aria-label="收起面板" onClick={() => setVerifyTab(null)}>
                          <X size={14} />
                        </button>
                      </div>

                      {verifyTab === 'xhs' ? (
                        <form className="shop-verify-body" onSubmit={event => { event.preventDefault(); void submitXhsOrder(selected) }}>
                          {!user ? (
                            <button type="button" className="shop-btn solid" onClick={() => { setPendingOpenXhs(true); openAuth('register') }}>
                              5 秒登录/注册后核销小红书订单
                            </button>
                          ) : (
                            <>
                              <input
                                className="shop-xhs-input"
                                type="text"
                                value={xhsOrderNo}
                                placeholder="输入小红书订单编号（如 P7890...）"
                                disabled={xhsBusy}
                                onChange={event => setXhsOrderNo(event.target.value)}
                              />
                              <input
                                ref={xhsFileInputRef}
                                type="file"
                                accept="image/*"
                                style={{ display: 'none' }}
                                onChange={event => {
                                  const file = event.target.files?.[0]
                                  event.target.value = ''
                                  if (!file) return
                                  setXhsError('')
                                  void compressOrderScreenshot(file)
                                    .then(setXhsScreenshot)
                                    .catch(err => setXhsError(err instanceof Error ? err.message : '截图读取失败。'))
                                }}
                              />
                              <div className="shop-xhs-upload-row">
                                <button type="button" className="shop-btn" disabled={xhsBusy} onClick={() => xhsFileInputRef.current?.click()}>
                                  <ImagePlus size={14} />{xhsScreenshot ? '重选截图' : '上传订单截图'}
                                </button>
                                <button type="submit" className="shop-btn solid" disabled={xhsBusy || !xhsOrderNo.trim() || !xhsScreenshot}>
                                  {xhsBusy ? 'AI 核验中…' : '核验并开通'}
                                </button>
                              </div>
                              {xhsScreenshot && (
                                <div className="shop-xhs-preview">
                                  <img src={xhsScreenshot} alt="订单截图预览" />
                                  <span>已选截图，需含完整「订单编号」和「订单状态」</span>
                                </div>
                              )}
                              {xhsError && <p className="shop-redeem-error" role="alert">{xhsError}</p>}
                            </>
                          )}
                        </form>
                      ) : (
                        <form className="shop-verify-body" onSubmit={event => { event.preventDefault(); void submitRedeem(selected) }}>
                          <div className="shop-redeem-row">
                            <input
                              ref={redeemInputRef}
                              type="text"
                              value={redeemCode}
                              placeholder={`输入通用卡密（需 ${selected.pointsCost ?? 1} 点）`}
                              disabled={redeemBusy}
                              onChange={event => setRedeemCode(event.target.value)}
                            />
                            <button type="submit" className="shop-btn solid" disabled={redeemBusy || !redeemCode.trim()}>
                              {redeemBusy ? '验证中…' : '立即获取'}
                            </button>
                          </div>
                          {user && user.points < (selected.pointsCost ?? 1) && (
                            <button
                              type="button"
                              className="shop-link-btn left"
                              onClick={() => { setSelected(undefined); setCenterOpen(true); setTopupError('') }}
                            >
                              <Coins size={12} /> 账号当前余额 {user.points} 点，去用户中心充值点数 →
                            </button>
                          )}
                          {redeemError && <p className="shop-redeem-error" role="alert">{redeemError}</p>}
                          {redeemAccountOk && (
                            <div className="shop-redeem-ok" role="status">
                              <span><Check size={14} style={{ verticalAlign: '-2px', marginRight: 4 }} />{redeemAccountOk.message}</span>
                              <a className="shop-btn solid compact" href={redeemAccountOk.playUrl} target="_blank" rel="noopener noreferrer">
                                <Play size={13} />在线玩
                              </a>
                            </div>
                          )}
                          {guestChoice && (
                            <div className="shop-guest-choice" role="status">
                              <p className="shop-guest-choice-title">
                                <Check size={14} />
                                {guestChoice.repeat ? '该卡密已兑换过此商品' : '点数兑换成功'}（余 {guestChoice.remainingPoints} 点）：
                              </p>
                              <div className="shop-guest-choice-actions">
                                <button type="button" className="shop-btn compact" onClick={() => triggerHtmlDownload(guestChoice.html, guestChoice.filename)}>
                                  <Download size={13} />直接下载
                                </button>
                                <button
                                  type="button"
                                  className="shop-btn solid compact"
                                  onClick={() => {
                                    void copyTextWithToast(guestChoice.claimCode, `已复制校验码 ${guestChoice.claimCode}`)
                                    openAuth('register', guestChoice.claimCode)
                                  }}
                                >
                                  <Copy size={13} />复制校验码导入账号
                                </button>
                              </div>
                            </div>
                          )}
                        </form>
                      )}
                    </div>
                  )}

                  <div className="shop-dock-bar">
                    <div className="shop-price">
                      {selected.price ? <><em>¥</em><strong>{selected.price}</strong></> : <strong>精选</strong>}
                      {selected.originalPrice && <del>¥{selected.originalPrice}</del>}
                    </div>
                    <div className="shop-dock-btns">
                      {user && user.points >= (selected.pointsCost ?? 1) ? (
                        <button
                          type="button"
                          className="shop-btn solid"
                          disabled={balancePayBusy}
                          onClick={() => void handleBalanceUnlock(selected)}
                        >
                          <Coins size={15} />{balancePayBusy ? '开通中…' : `余额支付(${selected.pointsCost ?? 1}点)`}
                        </button>
                      ) : selectedBuyUrl ? (
                        <a className="shop-btn solid" href={selectedBuyUrl} target="_blank" rel="noopener noreferrer">
                          <ExternalLink size={15} />{selectedBuyLabel === '点击购买卡密' ? '购买卡密' : selectedBuyLabel}
                        </a>
                      ) : (
                        <button type="button" className="shop-btn solid" onClick={() => void copyTextWithToast(XHS_ID, `已复制小红书号 ${XHS_ID}`)}>
                          <Copy size={15} />购买卡密
                        </button>
                      )}
                      <button
                        type="button"
                        className={`shop-btn${verifyTab ? ' is-open' : ''}`}
                        onClick={() => setVerifyTab(prev => prev ? null : 'points')}
                      >
                        <KeyRound size={14} />{verifyTab ? '收起' : '核销 / 输卡密'}
                      </button>
                    </div>
                  </div>

                  <button
                    type="button"
                    className="shop-xhs-strip"
                    onClick={() => void copyTextWithToast(XHS_ID, `已复制小红书号 ${XHS_ID}`)}
                  >
                    <span>小红书搜「{XHS_NAME}」· 号 {XHS_ID}</span>
                    <em>复制</em>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* User Center Modal */}
      {centerOpen && user && (
        <div
          className="shop-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="我的产品库"
          onClick={event => { if (event.target === event.currentTarget) setCenterOpen(false) }}
        >
          <div className="shop-modal">
            <div className="shop-modal-grabber" aria-hidden="true" />
            <div className="shop-modal-head">
              <div className="shop-modal-title-wrap">
                <div className="shop-card-meta">
                  <span className="shop-badge inline">用户中心</span>
                  <span className="shop-kind-pill inline">@{user.username}</span>
                </div>
                <h2>{user.nickname} 的产品库（{owned.length}）</h2>
              </div>
              <div className="shop-modal-head-right">
                <button type="button" className="shop-btn compact" onClick={() => void handleLogout()}>
                  <LogOut size={14} />退出
                </button>
                <button type="button" className="shop-close-btn" aria-label="关闭用户中心" onClick={() => setCenterOpen(false)}>
                  <X size={18} />
                </button>
              </div>
            </div>

            <div className="shop-modal-scroll">
              <form className="shop-balance-card" onSubmit={submitTopup}>
                <div className="shop-balance-head">
                  <div className="shop-balance-num">
                    <span><Coins size={15} />当前点数余额</span>
                    <strong className={balancePulse ? 'is-pulsing' : ''}>{user.points} <em>点</em></strong>
                  </div>
                  {globalBuyUrl && (
                    <a className="shop-btn compact" href={globalBuyUrl} target="_blank" rel="noopener noreferrer">
                      <ExternalLink size={13} />购买点数卡密
                    </a>
                  )}
                </div>
                <div className="shop-redeem-row">
                  <input
                    type="text"
                    value={topupCode}
                    placeholder="输入 1点 / 5点 / 10点 通用卡密充值到账号"
                    disabled={topupBusy}
                    onChange={event => setTopupCode(event.target.value)}
                  />
                  <button type="submit" className="shop-btn solid" disabled={topupBusy || !topupCode.trim()}>
                    {topupBusy ? '充值中…' : '充值点数'}
                  </button>
                </div>
                {topupError && <p className="shop-redeem-error" role="alert">{topupError}</p>}
              </form>

              {owned.length === 0 ? (
                <div className="shop-empty compact">
                  <p>账号里还没有产品，去展示馆点开任意产品，使用「小红书订单核销」或「通用点数卡密」即可存入账号在线玩。</p>
                </div>
              ) : (
                <div className="shop-owned-list">
                  {owned.map(entry => {
                    const info = itemsById.get(entry.productId)
                    return (
                      <div key={entry.productId} className="shop-owned-item">
                        <div className="shop-owned-top">
                          {info && isShopImage(info.cover) && (
                            <img className="shop-owned-thumb" src={info.cover} alt={info.name} loading="lazy" />
                          )}
                          <div className="shop-owned-info">
                            <strong>{info?.productCode ? `${info.productCode} · ` : ''}{info?.name || entry.productId}</strong>
                            <span>{info ? (engineLabels[info.engineId] ?? '互动作品') : '数字产品'} · {new Date(entry.acquiredAt).toLocaleDateString()} 获取</span>
                            {entry.shareToken && (
                              <span className="shop-owned-share-tip">分享链接：{formatShareExpiry(entry.shareExpiresAt)}</span>
                            )}
                          </div>
                        </div>
                        <div className="shop-owned-actions">
                          <a className="shop-btn solid compact" href={entry.playUrl} target="_blank" rel="noopener noreferrer">
                            <Play size={13} />在线打开
                          </a>
                          <button
                            type="button"
                            className="shop-btn compact"
                            disabled={shareBusyId === entry.productId}
                            onClick={() => void handleShareProduct(entry.productId, false)}
                          >
                            <Share2 size={13} />{shareBusyId === entry.productId ? '生成中…' : '分享给朋友'}
                          </button>
                          {entry.shareToken && (
                            <button
                              type="button"
                              className="shop-btn compact"
                              disabled={shareBusyId === entry.productId}
                              onClick={() => void handleShareProduct(entry.productId, true)}
                            >
                              <RefreshCw size={13} />换新链接
                            </button>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Lightweight Login / Register Modal */}
      {authModal && (
        <div
          className="shop-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={authModal === 'register' ? '注册账号' : '登录账号'}
          onClick={event => { if (event.target === event.currentTarget) setAuthModal(null) }}
        >
          <div className="shop-modal shop-auth-modal">
            <div className="shop-modal-grabber" aria-hidden="true" />
            <div className="shop-modal-head">
              <div className="shop-modal-title-wrap">
                <span className="shop-badge inline">{authModal === 'register' ? '5 秒轻量化注册' : '账号登录'}</span>
                <h2>{authModal === 'register' ? '创建账号保存您的产品' : '登录查看我的产品库'}</h2>
              </div>
              <button type="button" className="shop-close-btn" aria-label="关闭" onClick={() => setAuthModal(null)}>
                <X size={18} />
              </button>
            </div>
            <form className="shop-auth-form" onSubmit={submitAuth}>
              {pendingClaimCode && (
                <div className="shop-auth-pending">
                  <KeyRound size={14} />
                  <span>完成后将自动绑定校验码 <code>{pendingClaimCode}</code></span>
                </div>
              )}
              <label className="shop-field">
                <span>账号（手机号、昵称或字母数字均可，无需短信验证）</span>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={32}
                  value={authUsername}
                  placeholder="例如 xiaohongshu123 或手机号"
                  onChange={e => setAuthUsername(e.target.value)}
                />
              </label>
              {authModal === 'register' && (
                <label className="shop-field">
                  <span>显示昵称（选填）</span>
                  <input
                    type="text"
                    maxLength={32}
                    value={authNickname}
                    placeholder="留空则默认使用账号名"
                    onChange={e => setAuthNickname(e.target.value)}
                  />
                </label>
              )}
              <label className="shop-field">
                <span>密码（4 位以上，请牢记方便下次登录）</span>
                <input
                  type="password"
                  required
                  minLength={4}
                  maxLength={64}
                  value={authPassword}
                  placeholder="请输入密码"
                  onChange={e => setAuthPassword(e.target.value)}
                />
              </label>
              {authError && <p className="shop-redeem-error" role="alert">{authError}</p>}
              <button type="submit" className="shop-btn solid lg" disabled={authBusy}>
                {authBusy ? '处理中…' : authModal === 'register' ? '注册并进入' : '立即登录'}
              </button>
              <button
                type="button"
                className="shop-auth-switch"
                onClick={() => { setAuthModal(authModal === 'register' ? 'login' : 'register'); setAuthError('') }}
              >
                {authModal === 'register' ? '已有账号？点击直接登录' : '还没有账号？5 秒免费注册'}
              </button>
            </form>
          </div>
        </div>
      )}

      {lightbox && (
        <ShopLightbox
          images={lightbox.images}
          initialIndex={lightbox.index}
          alt={lightbox.alt}
          onClose={() => setLightbox(null)}
        />
      )}

      {toast && (
        <div className="shop-toast" role="status" aria-live="polite">
          <Check size={15} />
          <span>{toast}</span>
        </div>
      )}
    </div>
  )
}

createRoot(document.getElementById('shop-root')!).render(<StrictMode><ShopApp /></StrictMode>)
