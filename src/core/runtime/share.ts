import type { Product, QuizResult } from '../schema'
import {
  computePosterLayout,
  POSTER_HEIGHT,
  POSTER_WIDTH,
  resolvePosterImages,
  truncateText,
} from './share/layout'
import {
  decodeImage,
  drawBackdropLayer,
  drawFooter,
  drawHeader,
  drawHeroSection,
  drawInfoSection,
  drawOuterFrame,
  FONT_STACKS,
  resolveFontFamily,
} from './share/primitives'
import { resolveShareStyle } from './share/styles'

export type ShareExtra = {
  engine?: 'quiz' | 'story' | 'utility' | 'party'
  badge?: string
  summary?: string
  metrics?: { label: string; value?: number; text?: string }[]
}

async function resolveDecodedImages(
  theme: Pick<Product['theme'], 'backgroundImage' | 'mobileBackgroundImage'>,
  info: Pick<Product['info'], 'cover'>,
  result: Pick<QuizResult, 'image'>,
) {
  const urls = resolvePosterImages(theme, info, result)
  const backdropImg = urls.backdrop ? await decodeImage(urls.backdrop) : null

  const heroCandidates = [result.image, info.cover].filter(Boolean)
  let heroImg: HTMLImageElement | null = null
  for (const candidate of heroCandidates) {
    heroImg = await decodeImage(candidate)
    if (heroImg) break
  }
  if (!heroImg && backdropImg) heroImg = backdropImg

  return { backdropImg, heroImg }
}

export async function renderSharePoster(
  canvas: HTMLCanvasElement,
  product: Pick<Product, 'theme' | 'info'>,
  result: Pick<QuizResult, 'image' | 'name' | 'subtitle' | 'keywords'>,
  extra?: ShareExtra,
) {
  canvas.width = POSTER_WIDTH
  canvas.height = POSTER_HEIGHT
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('浏览器无法生成图片。')

  const { theme, info } = product
  const recipe = resolveShareStyle(theme)
  const bodyFamily = FONT_STACKS[theme.font]
  const headingFamily = resolveFontFamily(recipe.headingMode, theme.font)

  const { backdropImg, heroImg } = await resolveDecodedImages(theme, info, result)
  const metrics = (extra?.metrics ?? []).slice(0, 4)
  const keywords = result.keywords.map(k => k.trim()).filter(Boolean).slice(0, 5)
  const metricsMode = metrics.some(item => typeof item.value === 'number' && Number.isFinite(item.value))
    ? 'bars'
    : 'cards'

  const measureTitle = (text: string, fontSize: number) => {
    ctx.font = `${recipe.titleWeight} ${fontSize}px ${headingFamily}`
    return ctx.measureText(text).width
  }
  const measureText = (text: string, fontSize: number) => {
    ctx.font = `400 ${fontSize}px ${bodyFamily}`
    return ctx.measureText(text).width
  }

  const layout = computePosterLayout({
    hasHeroImage: Boolean(heroImg),
    hasHeaderBar: recipe.headerBarStyle !== 'none',
    centeredHeader: recipe.centeredHeader,
    outerInset: recipe.outerInset,
    contentInset: recipe.contentInset,
    hasBadge: Boolean(extra?.badge),
    title: result.name || '测试结果',
    subtitle: result.subtitle || '',
    summary: extra?.summary || '',
    metricsCount: metrics.length,
    metricsMode,
    keywordsCount: keywords.length,
    measureTitle,
    measureText,
  })

  drawBackdropLayer(ctx, theme, recipe, backdropImg)
  drawOuterFrame(ctx, theme, recipe, layout, Boolean(backdropImg))
  drawHeader(ctx, info.name || '数字产品', extra?.badge, theme, recipe, layout, bodyFamily, headingFamily)
  const heroCaption = info.subtitle.trim() || info.description.trim() || info.name.trim()
  drawHeroSection(
    ctx,
    heroImg,
    heroCaption,
    theme,
    recipe,
    layout,
    headingFamily,
    bodyFamily,
  )
  drawInfoSection(ctx, theme, recipe, layout, metrics, keywords, headingFamily, bodyFamily)

  const footerText = info.brand.trim() || (heroImg ? (info.subtitle.trim() || info.name.trim()) : info.name.trim())
  drawFooter(ctx, footerText, theme, recipe, layout, bodyFamily)
  return { layout, recipe, truncateText }
}

export async function saveShareCard(
  product: Pick<Product, 'theme' | 'info'>,
  result: Pick<QuizResult, 'image' | 'name' | 'subtitle' | 'keywords'>,
  extra?: ShareExtra,
) {
  const canvas = document.createElement('canvas')
  await renderSharePoster(canvas, product, result, extra)

  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('无法保存结果图片。')
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `${(result.name || '测试结果').replace(/[<>:"/\\|?*]/g, '_')}.png`
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
