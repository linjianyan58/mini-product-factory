import type { GlobalLiveSettings, ProductLiveConfig } from '../core/live'

export type StatBucket = {
  openPv: number
  openUv: number
  completePv: number
  completeUv: number
}

export type ProductLiveStats = {
  today: StatBucket
  last7d: StatBucket
  total: StatBucket
}

export type UploadedHtmlMeta = {
  filename: string
  bytes: number
  updatedAt: string
}

export type LiveSummaryResponse = {
  settings: GlobalLiveSettings
  configs: Record<string, ProductLiveConfig>
  stats: Record<string, ProductLiveStats>
  deliverableIds?: string[]
  uploadedHtmlMeta?: Record<string, UploadedHtmlMeta>
  productCodes?: Record<string, string>
}

export type ProductCodeItem = {
  code: string
  productId: string
  status: 'active' | 'used' | 'revoked'
  note: string
  createdAt: string
  redeemedBy: string
  redeemedAt: string
}

export type ProductCodesResponse = {
  codes: ProductCodeItem[]
  stats: {
    total: number
    active: number
    used: number
    revoked: number
  }
}

export type CardKeyRedemption = {
  productId: string
  productName: string
  pointsCost: number
  redeemedAt: string
}

export type CardKeyItem = {
  code: string
  totalPoints: number
  remainingPoints: number
  status: 'active' | 'used' | 'revoked'
  note: string
  createdAt: string
  lastUsedAt: string
  redemptions: CardKeyRedemption[]
}

export type CardKeysResponse = {
  keys: CardKeyItem[]
  stats: {
    total: number
    active: number
    used: number
    revoked: number
    remainingPoints: number
  }
}

async function liveRequest<T>(path: string, method: 'GET' | 'PUT' | 'POST' | 'DELETE' = 'GET', body?: unknown): Promise<T> {
  const response = await fetch('/api/workspace/live' + path, {
    method,
    ...(body !== undefined && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    cache: 'no-store',
    credentials: 'same-origin',
    redirect: 'error',
  })
  const result = await response.json().catch(() => ({}))
  if (!response.ok) {
    throw new Error(typeof result.error === 'string' ? result.error : '无法读取或保存远程运营配置。')
  }
  return result as T
}

export const loadLiveSummary = () => liveRequest<LiveSummaryResponse>('/summary')
export const saveLiveSettings = (settings: GlobalLiveSettings) => liveRequest<GlobalLiveSettings>('/settings', 'PUT', settings)
export const saveProductLiveConfig = (productId: string, config: ProductLiveConfig) =>
  liveRequest<ProductLiveConfig>(`/product/${encodeURIComponent(productId)}`, 'PUT', config)
export const quickListProducts = (productIds: string[]) =>
  liveRequest<{ configs: Record<string, ProductLiveConfig>; newlyListedIds: string[] }>('/quick-list', 'POST', { productIds })
export const loadCardKeys = () => liveRequest<CardKeysResponse>('/keys')
export const generateCardKeys = (payload: { count: number; points: number; prefix: string; note: string }) =>
  liveRequest<{ created: string[]; count: number; points: number }>('/keys/generate', 'POST', payload)
export const revokeCardKey = (code: string) => liveRequest<{ ok: boolean }>('/keys/revoke', 'POST', { code })
export const deleteCardKey = (code: string) => liveRequest<{ ok: boolean }>('/keys', 'DELETE', { code })
export const loadProductCodes = () => liveRequest<ProductCodesResponse>('/codes')
export const generateProductCodes = (payload: { productId: string; count: number; prefix: string; note: string }) =>
  liveRequest<{ created: string[]; count: number; productId: string }>('/codes/generate', 'POST', payload)
export const revokeProductCode = (code: string) => liveRequest<{ ok: boolean }>('/codes/revoke', 'POST', { code })
export const deleteProductCode = (code: string) => liveRequest<{ ok: boolean }>('/codes', 'DELETE', { code })
export type XhsOrderItem = {
  orderNo: string
  userId: string
  username: string
  productId: string
  productName: string
  ocrOrderNo: string
  ocrStatus: string
  ocrStatusText: string
  ocrSummary: string
  reviewStatus: 'pending' | 'approved' | 'revoked'
  createdAt: string
  reviewedAt: string
  screenshotUrl: string
}

export type XhsOrdersResponse = {
  orders: XhsOrderItem[]
  stats: {
    total: number
    pending: number
    approved: number
    revoked: number
  }
}

export const loadXhsOrders = () => liveRequest<XhsOrdersResponse>('/xhs-orders')
export const approveXhsOrder = (orderNo: string) => liveRequest<{ ok: boolean }>('/xhs-orders/approve', 'POST', { orderNo })
export const revokeXhsOrder = (orderNo: string) => liveRequest<{ ok: boolean }>('/xhs-orders/revoke', 'POST', { orderNo })
export type ShopUserOwnedProduct = {
  productId: string
  productCode: string
  productName: string
  acquiredAt: string
  source: string
}

export type ShopUserAdminItem = {
  id: string
  username: string
  nickname: string
  points: number
  createdAt: string
  products: ShopUserOwnedProduct[]
}

export type ShopUsersResponse = {
  users: ShopUserAdminItem[]
  catalog: Array<{ id: string; productCode: string; name: string }>
  stats: {
    totalUsers: number
    totalGrants: number
  }
}

export const loadShopUsers = () => liveRequest<ShopUsersResponse>('/users')
export const grantShopUserProduct = (userId: string, productId: string) =>
  liveRequest<{ ok: boolean }>('/users/grant', 'POST', { userId, productId })
export const revokeShopUserProduct = (userId: string, productId: string) =>
  liveRequest<{ ok: boolean }>('/users/revoke', 'POST', { userId, productId })
export const adjustShopUserPoints = (userId: string, delta: number) =>
  liveRequest<{ ok: boolean; points: number }>('/users/points', 'POST', { userId, delta })
export const uploadProductBuyerHtml = (productId: string, filename: string, html: string) =>
  liveRequest<{ ok: boolean; productId: string; filename: string; bytes: number; updatedAt: string }>(
    `/product/${encodeURIComponent(productId)}/html`,
    'POST',
    { filename, html },
  )
