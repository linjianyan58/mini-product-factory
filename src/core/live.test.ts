import { describe, expect, it } from 'vitest'
import { buildProductHtml } from './export'
import { normalizeLiveOrigin, safeHttpUrl } from './live'
import { personalityProduct } from '../data/templates/quiz'

describe('远程统计、公告与导出 CSP 控制', () => {
  it('严格校验来源域名和跳转链接，拦截不安全协议', () => {
    expect(normalizeLiveOrigin('https://szcp.lfgm88.cn/shop')).toBe('https://szcp.lfgm88.cn')
    expect(normalizeLiveOrigin('http://127.0.0.1:4198/')).toBe('http://127.0.0.1:4198')
    expect(normalizeLiveOrigin('http://example.com')).toBe('')
    expect(normalizeLiveOrigin('javascript:alert(1)')).toBe('')

    expect(safeHttpUrl('https://www.xiaohongshu.com/user/123')).toBe('https://www.xiaohongshu.com/user/123')
    expect(safeHttpUrl('javascript:alert(1)')).toBe('')
    expect(safeHttpUrl('data:text/html,hi')).toBe('')
  })

  it('开启远程配置时精准写入单一 connect-src，关闭或纯离线时不放行外部连接', () => {
    const product = personalityProduct()
    const offlineHtml = buildProductHtml(product, { live: null })
    expect(offlineHtml).not.toContain('connect-src')
    expect(offlineHtml).toContain("default-src 'none';")

    const liveHtml = buildProductHtml(product, {
      live: { productId: product.id, origin: 'https://szcp.lfgm88.cn/' },
    })
    expect(liveHtml).toContain('connect-src https://szcp.lfgm88.cn;')
    expect(liveHtml).toContain('"origin":"https://szcp.lfgm88.cn"')

    const disabledProduct = { ...product, live: { enabled: false, origin: 'https://szcp.lfgm88.cn' } }
    expect(buildProductHtml(disabledProduct)).not.toContain('connect-src')
  })
})
