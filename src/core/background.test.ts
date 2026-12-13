import { describe, expect, it } from 'vitest'
import { backgroundForViewport, imageSource } from './runtime/background'

const desktop = 'data:image/png;base64,AAAA'
const mobile = 'data:image/jpeg;base64,BBBB'

describe('双方向背景选择与回退', () => {
  it('按视口方向选择对应图片，单图时互相回退，无图时返回空串', () => {
    expect(backgroundForViewport({ backgroundImage: desktop, mobileBackgroundImage: mobile }, false)).toBe(desktop)
    expect(backgroundForViewport({ backgroundImage: desktop, mobileBackgroundImage: mobile }, true)).toBe(mobile)

    expect(backgroundForViewport({ backgroundImage: desktop, mobileBackgroundImage: '' }, true)).toBe(desktop)
    expect(backgroundForViewport({ backgroundImage: '', mobileBackgroundImage: mobile }, false)).toBe(mobile)

    expect(backgroundForViewport({ backgroundImage: '', mobileBackgroundImage: '' }, false)).toBe('')
    expect(backgroundForViewport({ backgroundImage: '', mobileBackgroundImage: '' }, true)).toBe('')
  })

  it('拒绝非法远程链接与非位图 Data URL', () => {
    expect(imageSource('https://example.invalid/bg.png')).toBe('')
    expect(imageSource('data:image/svg+xml;base64,PHN2Zz4=')).toBe('')
    expect(backgroundForViewport({
      backgroundImage: 'https://example.invalid/bg.png',
      mobileBackgroundImage: mobile,
    }, false)).toBe(mobile)
  })
})
