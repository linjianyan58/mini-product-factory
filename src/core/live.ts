export type LiveAnnouncement = {
  enabled: boolean
  badge: string
  title: string
  body: string
  ctaLabel: string
  ctaUrl: string
  copyLabel: string
  copyText: string
}

export type LiveTextOverrides = {
  subtitle?: string
  description?: string
  resultNote?: string
  disclaimer?: string
  brand?: string
}

export type ShopListing = {
  listed: boolean
  price: string
  originalPrice: string
  badge: string
  buyUrl: string
  buyLabel: string
  order: number
  pointsCost?: number
}

export type ProductLiveConfig = {
  announcementMode: 'inherit' | 'custom' | 'off'
  announcement: LiveAnnouncement
  overrides: LiveTextOverrides
  shop: ShopListing
}

export type GlobalLiveSettings = {
  defaultEnabled: boolean
  announcement: LiveAnnouncement
  shopTitle: string
  shopSubtitle: string
  contactLabel: string
  contactValue: string
  defaultBuyUrl?: string
}

export type RuntimeLiveConfig = {
  productId: string
  origin: string
}

export type LivePayload = {
  announcement: LiveAnnouncement | null
  overrides: LiveTextOverrides
  shopUrl: string
}

export function normalizeLiveOrigin(raw?: string): string {
  const trimmed = raw?.trim() ?? ''
  if (!trimmed) return ''
  try {
    const parsed = new URL(trimmed)
    const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname)
    if (parsed.protocol !== 'https:' && !(loopback && parsed.protocol === 'http:')) return ''
    if (parsed.username || parsed.password) return ''
    return parsed.origin
  } catch {
    return ''
  }
}

export function safeHttpUrl(raw?: string): string {
  const trimmed = raw?.trim() ?? ''
  if (!trimmed) return ''
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return ''
    return parsed.toString()
  } catch {
    return ''
  }
}

export function emptyAnnouncement(enabled = true): LiveAnnouncement {
  return {
    enabled,
    badge: '更多体验',
    title: '喜欢这类小互动？来看看更多数字产品',
    body: '点击逛逛我们的精选数字产品馆，涵盖测评、互动剧情与效率小工具。',
    ctaLabel: '前往产品展示馆',
    ctaUrl: '',
    copyLabel: '',
    copyText: '',
  }
}

export function defaultProductLiveConfig(): ProductLiveConfig {
  return {
    announcementMode: 'inherit',
    announcement: emptyAnnouncement(false),
    overrides: {},
    shop: {
      listed: false,
      price: '0.99',
      originalPrice: '',
      badge: '精选',
      buyUrl: '',
      buyLabel: '点击购买卡密',
      order: 100,
      pointsCost: 1,
    },
  }
}

export function defaultGlobalLiveSettings(): GlobalLiveSettings {
  return {
    defaultEnabled: true,
    announcement: emptyAnnouncement(true),
    shopTitle: '数字产品展示馆',
    shopSubtitle: '精心打磨的互动测试、分支剧情与轻量小工具，买后即开即用。',
    contactLabel: '小红书 / 微信咨询',
    contactValue: '',
    defaultBuyUrl: '',
  }
}
