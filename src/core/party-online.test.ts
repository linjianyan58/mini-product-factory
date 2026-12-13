import { describe, expect, it } from 'vitest'
import { renderQrSvg } from './runtime/qr'

describe('聚会多人联机二维码生成', () => {
  it('为典型房间邀请链接生成离线内嵌 SVG 二维码，超长链接安全降级', () => {
    const shortSvg = renderQrSvg('https://szcp.lfgm88.cn/room?code=4829')
    expect(shortSvg.startsWith('<svg ')).toBe(true)
    expect(shortSvg).toContain('viewBox="-2 -2 ')
    expect(shortSvg).toContain('<rect ')
    expect(shortSvg).toContain('</svg>')

    const longUrl = 'https://szcp.lfgm88.cn/room?code=4829&extra=' + 'x'.repeat(200)
    expect(renderQrSvg(longUrl)).toBe('')
  })
})
