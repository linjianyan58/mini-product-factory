import type { Product, QuizResult } from '../../schema'
import { backgroundForViewport, imageSource } from '../background'

export const POSTER_WIDTH = 1080
export const POSTER_HEIGHT = 1440

export type PosterMetric = {
  label: string
  value?: number
  text?: string
}

export type PosterImages = {
  backdrop: string
  hero: string
  heroFromBackdrop: boolean
}

export type Rect = {
  x: number
  y: number
  width: number
  height: number
}

export type LayoutInput = {
  hasHeroImage: boolean
  hasHeaderBar: boolean
  centeredHeader: boolean
  outerInset: number
  contentInset: number
  hasBadge: boolean
  title: string
  subtitle: string
  summary: string
  metricsCount: number
  metricsMode: 'bars' | 'cards'
  keywordsCount: number
  measureTitle: (text: string, fontSize: number) => number
  measureText: (text: string, fontSize: number) => number
}

export type PosterLayout = {
  outer: Rect
  headerBar?: Rect
  header: Rect
  badgeCenterY: number
  hero: Rect
  titleSize: number
  titleLines: string[]
  titleY: number
  subtitleLines: string[]
  subtitleY: number
  summaryLines: string[]
  summaryY: number
  metricsY: number
  metricsHeight: number
  metricsMode: 'bars' | 'cards'
  keywordsY: number
  footerRuleY: number
  footerTextY: number
}

const segmenter = new Intl.Segmenter('zh', { granularity: 'grapheme' })

export function parseHex(hex: string): [number, number, number] {
  const clean = hex.trim().replace(/^#/, '')
  const normalized = clean.length === 3
    ? clean.split('').map(ch => ch + ch).join('')
    : clean.slice(0, 6).padEnd(6, '0')
  const num = Number.parseInt(normalized, 16)
  if (!Number.isFinite(num)) return [0, 0, 0]
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255]
}

export function hexToRgba(hex: string, alpha: number): string {
  const [r, g, b] = parseHex(hex)
  const clamped = Math.max(0, Math.min(1, alpha))
  return `rgba(${r}, ${g}, ${b}, ${clamped.toFixed(3)})`
}

export function relativeLuminance(hex: string): number {
  const channels = parseHex(hex).map(channel => {
    const c = channel / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722
}

export function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA)
  const l2 = relativeLuminance(hexB)
  const lighter = Math.max(l1, l2)
  const darker = Math.min(l1, l2)
  return (lighter + 0.05) / (darker + 0.05)
}

export function isDarkColor(hex: string): boolean {
  return relativeLuminance(hex) < 0.24
}

export function mixHex(hexA: string, hexB: string, ratioB: number): string {
  const [r1, g1, b1] = parseHex(hexA)
  const [r2, g2, b2] = parseHex(hexB)
  const t = Math.max(0, Math.min(1, ratioB))
  const toHex = (value: number) => Math.round(value).toString(16).padStart(2, '0')
  return `#${toHex(r1 + (r2 - r1) * t)}${toHex(g1 + (g2 - g1) * t)}${toHex(b1 + (b2 - b1) * t)}`
}

export function pickReadableColor(backgroundHex: string, candidates: string[], minContrast = 4.5): string {
  for (const candidate of candidates) {
    if (contrastRatio(backgroundHex, candidate) >= minContrast) return candidate
  }
  return isDarkColor(backgroundHex) ? '#f6f2eb' : '#18181b'
}

export function resolvePosterImages(
  theme: Pick<Product['theme'], 'backgroundImage' | 'mobileBackgroundImage'>,
  info: Pick<Product['info'], 'cover'>,
  result: Pick<QuizResult, 'image'>,
): PosterImages {
  const backdrop = backgroundForViewport(theme, true)
  const resultImg = imageSource(result.image || '')
  const coverImg = imageSource(info.cover || '')
  const hero = resultImg || coverImg || backdrop
  return {
    backdrop,
    hero,
    heroFromBackdrop: Boolean(hero && !resultImg && !coverImg && hero === backdrop),
  }
}

export function coverCropRect(srcW: number, srcH: number, dstW: number, dstH: number) {
  if (srcW <= 0 || srcH <= 0 || dstW <= 0 || dstH <= 0) {
    return { sx: 0, sy: 0, sw: Math.max(1, srcW), sh: Math.max(1, srcH) }
  }
  const scale = Math.max(dstW / srcW, dstH / srcH)
  const sw = dstW / scale
  const sh = dstH / scale
  return {
    sx: Math.max(0, (srcW - sw) / 2),
    sy: Math.max(0, (srcH - sh) / 2),
    sw,
    sh,
  }
}

export function truncateText(
  measure: (text: string) => number,
  value: string,
  maxLines: number,
  maxWidth: number,
): string[] {
  const trimmed = value.trim()
  if (!trimmed || maxLines <= 0 || maxWidth <= 0) return []

  const trailingPunct = /^[，。、；：！？）》」』】…,.!?;:)\]]$/
  const rows: string[] = []
  let row = ''
  let overflowed = false

  for (const { segment } of segmenter.segment(trimmed)) {
    const newline = segment === '\n' || segment === '\r\n'
    if (newline) {
      rows.push(row.trim())
      row = ''
      if (rows.length >= maxLines) {
        overflowed = true
        break
      }
    } else if (row && measure(row + segment) > maxWidth) {
      if (trailingPunct.test(segment)) {
        if (measure(row + segment) <= maxWidth + 18) {
          row += segment
          continue
        }
        const glyphs = Array.from(row)
        if (glyphs.length > 1) {
          const carried = glyphs.pop()!
          rows.push(glyphs.join('').trim())
          row = carried + segment
          if (rows.length >= maxLines) {
            overflowed = true
            break
          }
          continue
        }
      }
      rows.push(row.trim())
      row = segment.trimStart()
      if (rows.length >= maxLines) {
        overflowed = true
        break
      }
    } else {
      row += segment
    }
  }

  if (!overflowed && row.trim()) rows.push(row.trim())
  if (rows.length <= maxLines && !overflowed) return rows

  rows.length = Math.min(rows.length, maxLines)
  const lastIndex = rows.length - 1
  if (lastIndex < 0) return []
  let glyphs = Array.from(rows[lastIndex])
  while (glyphs.length > 0 && measure(glyphs.join('') + '…') > maxWidth) {
    glyphs = glyphs.slice(0, -1)
  }
  rows[lastIndex] = glyphs.join('') + '…'
  return rows
}

function chooseTitleLayout(
  title: string,
  maxWidth: number,
  measureTitle: (text: string, size: number) => number,
) {
  const sizes = [74, 64, 54, 46]
  for (const size of sizes) {
    const lines = truncateText(value => measureTitle(value, size), title, 2, maxWidth)
    const last = lines[lines.length - 1] ?? ''
    if (!last.endsWith('…') || size === sizes[sizes.length - 1]) {
      return { size, lines }
    }
  }
  return { size: 46, lines: truncateText(value => measureTitle(value, 46), title, 2, maxWidth) }
}

export function computePosterLayout(input: LayoutInput): PosterLayout {
  const outer: Rect = {
    x: input.outerInset,
    y: input.outerInset,
    width: POSTER_WIDTH - input.outerInset * 2,
    height: POSTER_HEIGHT - input.outerInset * 2,
  }
  const contentX = input.contentInset
  const contentWidth = POSTER_WIDTH - contentX * 2

  const headerBarHeight = input.hasHeaderBar ? 50 : 0
  const headerBar: Rect | undefined = input.hasHeaderBar
    ? { x: outer.x, y: outer.y, width: outer.width, height: headerBarHeight }
    : undefined

  const headerTop = outer.y + headerBarHeight + 34
  const headerHeight = input.centeredHeader && input.hasBadge ? 92 : 58
  const header: Rect = { x: contentX, y: headerTop, width: contentWidth, height: headerHeight }
  const badgeCenterY = input.centeredHeader ? headerTop + 68 : headerTop + 26

  const footerHeight = 92
  const footerRuleY = outer.y + outer.height - footerHeight
  const footerTextY = footerRuleY + 26

  const titleChoice = chooseTitleLayout(input.title || '测试结果', contentWidth, input.measureTitle)
  const titleSize = titleChoice.size
  const titleLines = titleChoice.lines
  const titleLineHeight = Math.round(titleSize * 1.24)
  const titleHeight = titleLines.length * titleLineHeight

  const subtitleSize = 31
  const subtitleLineHeight = Math.round(subtitleSize * 1.38)
  const subtitleLines = truncateText(v => input.measureText(v, subtitleSize), input.subtitle, 2, contentWidth)
  const subtitleGap = subtitleLines.length ? 12 : 0
  const subtitleHeight = subtitleLines.length * subtitleLineHeight

  const clampedMetrics = Math.min(4, Math.max(0, input.metricsCount))
  const summarySize = 25
  const summaryLineHeight = Math.round(summarySize * 1.44)
  const maxSummaryLines = clampedMetrics >= 3 ? 2 : input.hasHeroImage ? 3 : 4
  const summaryLines = truncateText(v => input.measureText(v, summarySize), input.summary, maxSummaryLines, contentWidth)
  const summaryGap = summaryLines.length ? 16 : 0
  const summaryHeight = summaryLines.length * summaryLineHeight

  const metricsGap = clampedMetrics > 0 ? 22 : 0
  const metricsHeight = clampedMetrics === 0
    ? 0
    : input.metricsMode === 'bars'
      ? clampedMetrics * 50 + 6
      : clampedMetrics <= 2
        ? 86
        : 184

  const keywordsGap = input.keywordsCount > 0 ? 20 : 0
  const keywordsHeight = input.keywordsCount > 0 ? 44 : 0

  const infoTotalHeight =
    titleHeight +
    subtitleGap + subtitleHeight +
    summaryGap + summaryHeight +
    metricsGap + metricsHeight +
    keywordsGap + keywordsHeight

  const bodyTop = header.y + header.height + 24
  const bodyBottom = footerRuleY - 24
  const availableBody = Math.max(300, bodyBottom - bodyTop)

  const maxHero = input.hasHeroImage ? 620 : 380
  const minHero = input.hasHeroImage ? 280 : 220
  let heroHeight = Math.min(maxHero, Math.max(minHero, availableBody - infoTotalHeight - 36))

  // If extreme content still overflows available body height, shrink summary/hero proportionally.
  let finalSummaryLines = summaryLines
  let finalSummaryHeight = summaryHeight
  let finalInfoTotal = infoTotalHeight
  if (heroHeight + finalInfoTotal + 32 > availableBody && finalSummaryLines.length > 1) {
    finalSummaryLines = truncateText(v => input.measureText(v, summarySize), input.summary, 1, contentWidth)
    finalSummaryHeight = finalSummaryLines.length * summaryLineHeight
    finalInfoTotal =
      titleHeight +
      subtitleGap + subtitleHeight +
      (finalSummaryLines.length ? 14 : 0) + finalSummaryHeight +
      metricsGap + metricsHeight +
      keywordsGap + keywordsHeight
    heroHeight = Math.min(maxHero, Math.max(240, availableBody - finalInfoTotal - 32))
  }

  const spare = Math.max(0, availableBody - heroHeight - finalInfoTotal)
  const heroY = bodyTop + Math.round(spare * (input.hasHeroImage ? 0.14 : 0.22))
  const hero: Rect = { x: contentX, y: heroY, width: contentWidth, height: Math.round(heroHeight) }

  const infoStart = hero.y + hero.height + Math.max(26, Math.round(spare * (input.hasHeroImage ? 0.42 : 0.42)))
  const clampedInfoStart = Math.min(infoStart, bodyBottom - finalInfoTotal)
  const titleY = Math.max(hero.y + hero.height + 18, clampedInfoStart)
  const subtitleY = titleY + titleHeight + subtitleGap
  const summaryY = subtitleY + subtitleHeight + (finalSummaryLines.length ? summaryGap : 0)
  const metricsY = summaryY + finalSummaryHeight + (clampedMetrics > 0 ? metricsGap : 0)
  const keywordsY = metricsY + metricsHeight + (input.keywordsCount > 0 ? keywordsGap : 0)

  return {
    outer,
    headerBar,
    header,
    badgeCenterY,
    hero,
    titleSize,
    titleLines,
    titleY,
    subtitleLines,
    subtitleY,
    summaryLines: finalSummaryLines,
    summaryY,
    metricsY,
    metricsHeight,
    metricsMode: input.metricsMode,
    keywordsY,
    footerRuleY,
    footerTextY,
  }
}
