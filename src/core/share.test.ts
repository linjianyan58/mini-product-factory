import { describe, expect, it } from 'vitest'
import { defaultTheme, themes } from '../data/themes'
import { visualStyleIds } from './visual-styles'
import {
  computePosterLayout,
  contrastRatio,
  coverCropRect,
  pickReadableColor,
  POSTER_HEIGHT,
  POSTER_WIDTH,
  resolvePosterImages,
  truncateText,
} from './runtime/share/layout'
import { resolveShareStyle } from './runtime/share/styles'

const pngA = 'data:image/png;base64,AAAA'
const pngB = 'data:image/png;base64,BBBB'
const pngC = 'data:image/png;base64,CCCC'
const pngD = 'data:image/png;base64,DDDD'

describe('分享海报布局与样式纯函数', () => {
  it('海报图片按 result -> cover -> mobileBackground -> background 回退且不误判主视觉来源', () => {
    expect(resolvePosterImages(
      { backgroundImage: pngD, mobileBackgroundImage: pngC },
      { cover: pngB },
      { image: pngA },
    )).toEqual({ backdrop: pngC, hero: pngA, heroFromBackdrop: false })

    expect(resolvePosterImages(
      { backgroundImage: pngD, mobileBackgroundImage: '' },
      { cover: '' },
      { image: '' },
    )).toEqual({ backdrop: pngD, hero: pngD, heroFromBackdrop: true })

    expect(resolvePosterImages(
      { backgroundImage: '', mobileBackgroundImage: '' },
      { cover: '' },
      { image: '' },
    )).toEqual({ backdrop: '', hero: '', heroFromBackdrop: false })
  })

  it('coverCropRect 对横图、竖图、方图保持等比无拉伸裁切', () => {
    for (const [srcW, srcH, dstW, dstH] of [
      [1500, 1000, 900, 600],
      [1000, 1500, 900, 540],
      [1000, 1000, 900, 500],
      [800, 1200, 1080, 1440],
    ]) {
      const crop = coverCropRect(srcW, srcH, dstW, dstH)
      expect(crop.sw).toBeLessThanOrEqual(srcW + 0.01)
      expect(crop.sh).toBeLessThanOrEqual(srcH + 0.01)
      expect(crop.sw / crop.sh).toBeCloseTo(dstW / dstH, 3)
    }
  })

  it('truncateText 正确处理中文换行、显式换行和超长省略号', () => {
    const measure = (text: string) => Array.from(text).length * 20
    expect(truncateText(measure, '第一行\n第二行\n第三行', 2, 200)).toEqual(['第一行', '第二行…'])
    const wrapped = truncateText(measure, '一二三四五六七八九十甲乙丙丁', 2, 100)
    expect(wrapped).toHaveLength(2)
    expect(wrapped[1].endsWith('…')).toBe(true)
    expect(measure(wrapped[1])).toBeLessThanOrEqual(100)

    const noOrphanPeriod = truncateText(measure, '一二三四五。六七', 3, 100)
    expect(noOrphanPeriod[1]?.startsWith('。')).toBe(false)
    const carriedPunct = truncateText(t => Array.from(t).length * 25, '一二三四五。六七', 3, 125)
    expect(carriedPunct[0]).toBe('一二三四')
    expect(carriedPunct[1]?.startsWith('五。')).toBe(true)
  })

  it('十二套内置母版及无 styleId 的旧主题解析出各异的分享配方，未知主题回退 custom', () => {
    const signatures = new Set<string>()
    for (const styleId of visualStyleIds) {
      const theme = themes.find(item => item.id === styleId)!
      const recipe = resolveShareStyle(theme)
      expect(recipe.id).toBe(styleId)
      const legacy = { ...theme }
      delete (legacy as { styleId?: unknown }).styleId
      expect(resolveShareStyle(legacy).id).toBe(styleId)
      signatures.add(`${recipe.backdropPattern}:${recipe.heroShape}:${recipe.badgeStyle}:${recipe.metricStyle}:${recipe.footerStyle}`)
    }
    expect(signatures.size).toBe(12)

    const customRecipe = resolveShareStyle({ ...defaultTheme, id: 'custom-brand', styleId: undefined })
    expect(customRecipe.id).toBe('custom')
  })

  it('computePosterLayout 在极端长文案、无图和中心对齐场景下严格落在 1080×1440 内且互不重叠', () => {
    const measureText = (text: string, size: number) => Array.from(text).length * size * 0.9
    for (const hasHeroImage of [true, false]) {
      for (const centeredHeader of [true, false]) {
        const layout = computePosterLayout({
          hasHeroImage,
          hasHeaderBar: true,
          centeredHeader,
          outerInset: 38,
          contentInset: 92,
          hasBadge: true,
          title: '这是一个非常长且包含大量汉字的测试结果主标题用于验证自动缩字与双行截断',
          subtitle: '同样很长的副标题文本用于验证换行与高度分配不会挤压下方指标区域',
          summary: '一段很长的结局正文或者计算建议摘要，用来测试多行文本截取和整体画幅余量计算是否安全。',
          metricsCount: 4,
          metricsMode: 'bars',
          keywordsCount: 5,
          measureTitle: measureText,
          measureText,
        })
        expect(layout.outer.x).toBeGreaterThanOrEqual(0)
        expect(layout.outer.y + layout.outer.height).toBeLessThanOrEqual(POSTER_HEIGHT)
        expect(layout.outer.x + layout.outer.width).toBeLessThanOrEqual(POSTER_WIDTH)
        expect(layout.hero.y).toBeGreaterThan(layout.header.y + layout.header.height)
        expect(layout.titleY).toBeGreaterThan(layout.hero.y + layout.hero.height)
        expect(layout.keywordsY + 40).toBeLessThan(layout.footerRuleY)
      }
    }
  })

  it('深色主题文本颜色选择满足可读对比度阈值', () => {
    const archive = themes.find(item => item.id === 'archive')!
    const chosen = pickReadableColor(archive.surface, [archive.primary, archive.secondary, archive.textColor])
    expect(chosen).toBe(archive.secondary)
    expect(contrastRatio(archive.surface, chosen)).toBeGreaterThanOrEqual(4.5)
  })
})
