import type { Project } from '../core/project'
import { localDataUrl } from '../core/export'
import { imagePattern, type Theme } from '../core/schema'
import { openPlayerFrame, until } from './player-frame'
import type { templates } from './marketing-format'

export const screens = { reset: '产品首页', content: '说明 / 剧情页', choice: '答题 / 分支 / 输入页', result: '结果页' }
export type Screen = keyof typeof screens
export const sizes = {
  portrait: [1080, 1440, '3:4 竖版'],
  square: [1080, 1080, '1:1 正方形'],
  landscape: [1600, 900, '16:9 横版'],
  detail: [1080, 2400, '商品详情长图'],
} as const
export type Size = keyof typeof sizes
export type Template = keyof typeof templates
export type ArtworkVariant = 'poster' | 'dual' | 'tutorial' | 'detail'
export type ArtworkStep = { num: string; title: string; desc: string }
export type Artwork = {
  size: Size
  template: Template
  title: string
  subtitle: string
  body: string
  image: string
  background: string
  ink: string
  accent: string
  layout: 'image' | 'text'
  backdrop?: string
  variant?: ArtworkVariant
  secondaryImage?: string
  tertiaryImage?: string
  badge?: string
  chips?: string[]
  steps?: ArtworkStep[]
  surface?: string
  secondary?: string
  border?: string
  captions?: [string, string]
}

async function imageFrom(source: string) {
  const image = new Image()
  image.src = source
  await image.decode()
  return image
}

function freezeProjectForCapture(project: Project): Project {
  return {
    ...project,
    theme: {
      ...project.theme,
      tokens: {
        ...project.theme.tokens,
        motion: 'none',
      },
    },
  }
}

export async function captureResultCard(project: Project) {
  if (project.engineId === 'custom') return capturePlayer(project, 'result')
  const player = await openPlayerFrame(freezeProjectForCapture(project))
  try {
    const initial = player.doc.querySelector('#app > article')
    player.win.postMessage('mpf:result', '*')
    await until(() => player.doc.querySelector('#app > article') !== initial, '播放器尚无可用结果页。')
    const share = [...player.doc.querySelectorAll('button')].find(element => ['保存结果图片', '保存结局图片'].includes(element.textContent ?? ''))
    if (!share) throw new Error('当前内容尚无可保存的结果卡片。')
    share.click()
    await until(() => Boolean(player.diagnostics.latestImage), '播放器未能生成结果卡片。', 6000)
    return await localDataUrl(player.diagnostics.latestImage!)
  } finally { player.close() }
}

export async function capturePlayer(project: Project, screen: Screen, maxEdge?: number) {
  const player = await openPlayerFrame(freezeProjectForCapture(project))
  try {
    const { doc, win } = player
    if (project.engineId === 'custom') {
      if (screen !== 'reset') {
        win.postMessage('mpf:' + screen, '*')
        await new Promise(resolve => setTimeout(resolve, 140))
      }
    } else {
      const article = () => doc.querySelector('#app > article')
      const initial = article()
      if (!initial) throw new Error('播放器未渲染。')
      if (screen !== 'reset') {
        win.postMessage('mpf:' + screen, '*')
        await until(() => article() !== initial, '该产品尚未配置所选预览页面。')
      }
      if (screen === 'result' && (doc.querySelector('.utility-error') ||
        ['暂无可展示的结果', '剧情暂停'].includes(doc.querySelector('h1')?.textContent ?? ''))) {
        throw new Error('当前配置没有可截图的结果。')
      }
      if (screen === 'choice') {
        const firstRadio = doc.querySelector<HTMLInputElement>('.screen-question input[type="radio"]')
        if (firstRadio && !firstRadio.checked) firstRadio.click()
      }
    }

    await Promise.all([...doc.images].map(img => img.decode().catch(() => {})))
    await doc.fonts.ready
    await new Promise<void>(resolve => win.requestAnimationFrame(() => win.requestAnimationFrame(() => resolve())))
    if (doc.activeElement instanceof HTMLElement) doc.activeElement.blur()

    const width = 390
    const rootHeight = project.engineId === 'custom'
      ? Math.max(doc.body.scrollHeight, doc.documentElement.scrollHeight)
      : (doc.querySelector<HTMLElement>('#app')?.scrollHeight ?? 760)
    const naturalHeight = Math.max(667, Math.ceil(rootHeight))
    const height = Math.min(screen === 'result' ? 920 : 860, naturalHeight)

    const body = doc.body.cloneNode(true) as HTMLElement
    body.querySelectorAll('script, .live-announcement').forEach(node => node.remove())
    const origInputs = [...doc.querySelectorAll('input')]
    for (const [index, input] of [...body.querySelectorAll('input')].entries()) {
      const original = origInputs[index]
      if (!original) continue
      if (original.checked) input.setAttribute('checked', '')
      else input.removeAttribute('checked')
      if (original.value) input.setAttribute('value', original.value)
    }
    const origProgress = [...doc.querySelectorAll('progress')]
    for (const [index, bar] of [...body.querySelectorAll('progress')].entries()) {
      const original = origProgress[index]
      if (!original) continue
      bar.setAttribute('value', String(original.value))
      bar.setAttribute('max', String(original.max))
    }
    const origTextareas = [...doc.querySelectorAll('textarea')]
    for (const [index, area] of [...body.querySelectorAll('textarea')].entries()) {
      const original = origTextareas[index]
      if (original) area.textContent = original.value
    }
    const origSelects = [...doc.querySelectorAll('select')]
    for (const [index, select] of [...body.querySelectorAll('select')].entries()) {
      const original = origSelects[index]
      if (!original) continue
      for (const [optIdx, opt] of [...select.options].entries()) {
        if (optIdx === original.selectedIndex) opt.setAttribute('selected', '')
        else opt.removeAttribute('selected')
      }
    }
    for (const img of body.querySelectorAll('img')) {
      img.removeAttribute('decoding')
      img.removeAttribute('loading')
    }

    const ns = 'http://www.w3.org/1999/xhtml'
    const htmlEl = doc.createElementNS(ns, 'html')
    const lang = doc.documentElement.getAttribute('lang')
    if (lang) htmlEl.setAttribute('lang', lang)
    const rootStyle = doc.documentElement.getAttribute('style')
    if (rootStyle) htmlEl.setAttribute('style', rootStyle)

    const head = doc.createElementNS(ns, 'head')
    const sheet = doc.createElementNS(ns, 'style')
    sheet.textContent = [...doc.querySelectorAll('head style')].map(style => style.textContent).join('\n') +
      '\n*, *::before, *::after { animation: none !important; transition: none !important; }' +
      '\nhtml, body { margin: 0; width: 390px; min-height: 100%; background-attachment: scroll !important; }' +
      '\nbody[data-has-background=true] { background: var(--background) var(--background-image) center / cover no-repeat !important; }' +
      '\nbody[data-has-background=true]::before { display: none !important; }' +
      '\n.live-announcement { display: none !important; }'
    head.append(sheet)
    htmlEl.append(head, body)

    const content = new XMLSerializer().serializeToString(htmlEl)
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><foreignObject width="100%" height="100%">${content}</foreignObject></svg>`
    const image = await imageFrom('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg))
    const canvas = document.createElement('canvas')
    const scale = Math.min(3, (maxEdge ?? Infinity) / height)
    canvas.width = Math.round(width * scale)
    canvas.height = Math.round(height * scale)
    const context = canvas.getContext('2d')
    if (!context) throw new Error('浏览器不支持本地截图。')
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    if (context.getImageData(0, 0, 1, 1).data[3] === 0) throw new Error('浏览器无法渲染这份截图，请使用最新版 Chrome 或 Edge。')
    return canvas.toDataURL('image/png')
  } finally { player.close() }
}

function rows(ctx: CanvasRenderingContext2D, text: string, width: number, limit: number) {
  const result: string[] = []
  let row = ''
  for (const symbol of Array.from(text)) {
    if (symbol === '\n' || (row && ctx.measureText(row + symbol).width > width)) {
      result.push(row)
      row = symbol === '\n' ? '' : symbol.trimStart()
      if (result.length === limit) return [...result.slice(0, -1), result.at(-1)!.slice(0, -1) + '…']
    } else row += symbol
  }
  if (row) result.push(row)
  return result
}

function hexLuminance(hex: string) {
  const match = hex.trim().match(/^#([0-9a-f]{6})$/i)
  if (!match) return undefined
  const n = Number.parseInt(match[1], 16)
  return (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255
}

function isDarkHex(hex: string) {
  const lum = hexLuminance(hex)
  return lum !== undefined && lum < 0.32
}

function contrastOnAccent(accentHex: string) {
  const lum = hexLuminance(accentHex)
  return lum !== undefined && lum > 0.60 ? '#171923' : '#ffffff'
}

export function extractHighlights(text: string, limit = 4): string[] {
  return text
    .split(/[\n。；;|]+/)
    .map(part => part.replace(/^[\s•·\-*✅✨👉💡📌]+/, '').trim())
    .filter(part => part.length >= 2)
    .slice(0, limit)
}

export const supportedArtwork = (theme: Theme, title: string, subtitle: string, body: string): Artwork => ({
  size: 'portrait',
  template: 'magazine',
  title,
  subtitle,
  body,
  image: '',
  background: theme.background,
  ink: theme.textColor,
  accent: theme.primary,
  surface: theme.surface,
  secondary: theme.secondary,
  border: theme.border,
  layout: 'image',
})

type FontDesign = { family: string; titleScale: number; border: number; radius: number }

function designFor(template: Template): FontDesign {
  return {
    magazine: { family: '"PingFang SC", "Songti SC", "Microsoft YaHei", serif', titleScale: .062, border: 2, radius: 14 },
    oriental: { family: '"PingFang SC", "Songti SC", "Microsoft YaHei", serif', titleScale: .060, border: 4, radius: 16 },
    minimal: { family: 'system-ui, "PingFang SC", "Microsoft YaHei", sans-serif', titleScale: .058, border: 0, radius: 22 },
    playful: { family: '"PingFang SC", "Microsoft YaHei", sans-serif', titleScale: .058, border: 0, radius: 28 },
    game: { family: 'Consolas, "PingFang SC", "Microsoft YaHei", monospace', titleScale: .056, border: 5, radius: 8 },
  }[template]
}

function drawAmbientBackground(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  art: Artwork,
  design: FontDesign,
) {
  ctx.fillStyle = art.background
  ctx.fillRect(0, 0, width, height)

  const glowColor = art.secondary || art.accent
  const g1 = ctx.createRadialGradient(width * .86, height * .1, 20, width * .86, height * .1, width * .7)
  g1.addColorStop(0, glowColor)
  g1.addColorStop(1, 'transparent')
  ctx.save()
  ctx.globalAlpha = .11
  ctx.fillStyle = g1
  ctx.fillRect(0, 0, width, height)

  const g2 = ctx.createRadialGradient(width * .12, height * .85, 20, width * .12, height * .85, width * .65)
  g2.addColorStop(0, art.accent)
  g2.addColorStop(1, 'transparent')
  ctx.fillStyle = g2
  ctx.fillRect(0, 0, width, height)
  ctx.restore()

  if (art.template === 'playful') {
    ctx.save()
    ctx.globalAlpha = .10
    ctx.fillStyle = art.accent
    ctx.beginPath()
    ctx.arc(width * .90, height * .10, width * .20, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  }

  if (design.border > 0) {
    const inset = 34
    ctx.save()
    ctx.globalAlpha = .35
    ctx.strokeStyle = art.accent
    ctx.lineWidth = design.border
    ctx.beginPath()
    ctx.roundRect(inset, inset, width - inset * 2, height - inset * 2, design.radius)
    ctx.stroke()
    ctx.restore()
  }
}

function drawPill(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  font: string,
  fill: string,
  ink: string,
  radius = 999,
  stroke?: string,
): number {
  ctx.save()
  ctx.font = font
  const padX = 18
  const h = 38
  const w = Math.ceil(ctx.measureText(text).width) + padX * 2
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, radius)
  ctx.fillStyle = fill
  ctx.fill()
  if (stroke) {
    ctx.strokeStyle = stroke
    ctx.lineWidth = 1.5
    ctx.stroke()
  }
  ctx.fillStyle = ink
  ctx.textBaseline = 'middle'
  ctx.fillText(text, x + padX, y + h / 2 + 1)
  ctx.restore()
  return w
}

function drawChipsRow(
  ctx: CanvasRenderingContext2D,
  chips: string[],
  x: number,
  y: number,
  maxWidth: number,
  art: Artwork,
  design: FontDesign,
  centered = false,
) {
  const clean = chips.map(item => item.trim()).filter(Boolean).slice(0, 4)
  if (!clean.length) return
  const font = `600 22px ${design.family}`
  ctx.save()
  ctx.font = font
  const gap = 12
  const fitted = clean.map(label => rows(ctx, label, maxWidth - 36, 1)[0] ?? label)
  const widths = fitted.map(label => Math.ceil(ctx.measureText(label).width) + 34)
  let total = widths.reduce((sum, w) => sum + w, 0) + gap * Math.max(0, fitted.length - 1)
  const visible: string[] = [...fitted]
  while (total > maxWidth && visible.length > 1) {
    visible.pop()
    widths.pop()
    total = widths.reduce((sum, w) => sum + w, 0) + gap * Math.max(0, visible.length - 1)
  }
  let cursorX = centered ? x + Math.max(0, (maxWidth - total) / 2) : x
  const fill = art.surface || '#ffffff'
  const stroke = art.border || art.accent
  visible.forEach((label, idx) => {
    drawPill(ctx, label, cursorX, y, font, fill, art.ink, art.template === 'game' ? 6 : 999, stroke)
    cursorX += widths[idx] + gap
  })
  ctx.restore()
}

function drawPhoneMockup(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
  art: Artwork,
  caption?: string,
) {
  const darkBg = isDarkHex(art.background)
  const outerR = Math.round(w * .085)
  const bezel = Math.max(8, Math.round(w * .028))
  const innerR = Math.max(8, outerR - bezel)
  const sx = x + bezel
  const sy = y + bezel
  const sw = w - bezel * 2
  const sh = h - bezel * 2

  ctx.save()
  ctx.shadowColor = darkBg ? 'rgba(0, 0, 0, 0.45)' : 'rgba(18, 22, 36, 0.20)'
  ctx.shadowBlur = 34
  ctx.shadowOffsetX = 0
  ctx.shadowOffsetY = 16
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, outerR)
  ctx.fillStyle = darkBg ? '#252936' : '#1b1f29'
  ctx.fill()
  ctx.restore()

  ctx.save()
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, outerR)
  ctx.strokeStyle = darkBg ? 'rgba(255, 255, 255, 0.24)' : 'rgba(255, 255, 255, 0.14)'
  ctx.lineWidth = 2
  ctx.stroke()
  ctx.restore()

  ctx.save()
  ctx.beginPath()
  ctx.roundRect(sx, sy, sw, sh, innerR)
  ctx.clip()
  ctx.fillStyle = art.surface || art.background
  ctx.fillRect(sx, sy, sw, sh)
  const scale = sw / img.width
  const drawW = sw
  const drawH = img.height * scale
  if (drawH >= sh) {
    ctx.drawImage(img, sx, sy, drawW, drawH)
  } else {
    const coverScale = Math.max(sw / img.width, sh / img.height)
    const cw = img.width * coverScale
    const ch = img.height * coverScale
    ctx.drawImage(img, sx + (sw - cw) / 2, sy, cw, ch)
  }
  ctx.restore()

  if (caption?.trim()) {
    const font = '600 20px system-ui, "PingFang SC", "Microsoft YaHei", sans-serif'
    ctx.save()
    ctx.font = font
    const pillW = Math.min(w, Math.ceil(ctx.measureText(caption).width) + 32)
    drawPill(ctx, caption, x + (w - pillW) / 2, y + h + 14, font, art.surface || '#ffffff', art.ink, 999, art.border || art.accent)
    ctx.restore()
  }
}

function drawCardImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  art: Artwork,
) {
  ctx.save()
  ctx.shadowColor = 'rgba(18, 22, 36, 0.14)'
  ctx.shadowBlur = 24
  ctx.shadowOffsetY = 10
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, radius)
  ctx.fillStyle = art.surface || art.background
  ctx.fill()
  ctx.restore()

  ctx.save()
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, radius)
  ctx.clip()
  const scale = Math.max(w / img.width, h / img.height)
  const dw = img.width * scale
  const dh = img.height * scale
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh)
  ctx.restore()

  ctx.save()
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, radius)
  ctx.strokeStyle = art.border || 'rgba(0, 0, 0, 0.08)'
  ctx.lineWidth = 2
  ctx.stroke()
  ctx.restore()
}

function drawTextBlock(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  width: number,
  size: number,
  weight: number,
  maxLines: number,
  color: string,
  family: string,
) {
  ctx.save()
  ctx.fillStyle = color
  ctx.font = `${weight} ${size}px ${family}`
  ctx.textBaseline = 'top'
  const lines = rows(ctx, text, width, maxLines)
  const step = Math.round(size * 1.36)
  lines.forEach((line, index) => ctx.fillText(line, x, y + index * step, width))
  ctx.restore()
  return y + lines.length * step
}

function drawSurfaceCard(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  art: Artwork,
) {
  ctx.save()
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, radius)
  ctx.fillStyle = art.surface || art.background
  ctx.globalAlpha = art.surface ? .94 : .78
  ctx.fill()
  ctx.globalAlpha = .72
  ctx.strokeStyle = art.border || art.accent
  ctx.lineWidth = 1.5
  ctx.stroke()
  ctx.restore()
}

function renderPortraitPoster(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  art: Artwork,
  design: FontDesign,
  source?: HTMLImageElement,
) {
  const pad = 68
  const textW = width - pad * 2
  let y = 66

  if (art.badge?.trim()) {
    drawPill(ctx, art.badge.trim(), pad, y, `700 22px ${design.family}`, art.accent, contrastOnAccent(art.accent), design.radius === 8 ? 6 : 999)
    y += 52
  } else {
    ctx.fillStyle = art.accent
    ctx.fillRect(pad, y, 76, 6)
    y += 26
  }

  const titleText = art.title.trim() || '未命名商品'
  const titleSize = titleText.length > 12 ? 52 : 60
  y = drawTextBlock(ctx, titleText, pad, y, textW, titleSize, 700, 2, art.ink, design.family) + 12
  if (art.subtitle.trim()) {
    y = drawTextBlock(ctx, art.subtitle.trim(), pad, y, textW, 30, 500, 2, art.accent, design.family) + 10
  }

  const hasChips = Boolean(art.chips?.length)
  const highlights = extractHighlights(art.body, 2)
  const footerH = hasChips ? 66 : highlights.length ? 92 : 0
  const zoneTop = y + 20
  const zoneBottom = height - pad - (footerH ? footerH + 22 : 0)
  const zoneH = Math.max(320, zoneBottom - zoneTop)

  if (source) {
    const isPhoneShot = source.height / source.width >= 1.5
    if (isPhoneShot) {
      const ratio = Math.max(.44, Math.min(.55, source.width / source.height))
      const phoneH = Math.min(zoneH, 860)
      const phoneW = Math.min(textW, Math.round(phoneH * ratio))
      const px = Math.round((width - phoneW) / 2)
      const py = Math.round(zoneTop + (zoneH - phoneH) / 2)
      drawPhoneMockup(ctx, source, px, py, phoneW, phoneH, art)
    } else {
      const cardH = Math.min(zoneH, Math.round(textW * .76))
      const py = Math.round(zoneTop + (zoneH - cardH) / 2)
      drawCardImage(ctx, source, pad, py, textW, cardH, Math.max(16, design.radius), art)
    }
  }

  if (hasChips && art.chips) {
    drawChipsRow(ctx, art.chips, pad, height - pad - 48, textW, art, design, true)
  } else if (highlights.length) {
    const boxY = height - pad - 88
    drawSurfaceCard(ctx, pad, boxY, textW, 88, Math.max(14, design.radius), art)
    drawTextBlock(ctx, highlights.join(' · '), pad + 24, boxY + 25, textW - 48, 25, 500, 1, art.ink, design.family)
  }
}

function renderDualShowcase(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  art: Artwork,
  design: FontDesign,
  primaryImg?: HTMLImageElement,
  secondaryImg?: HTMLImageElement,
) {
  const pad = 64
  const textW = width - pad * 2
  let y = 62

  if (art.badge?.trim()) {
    drawPill(ctx, art.badge.trim(), pad, y, `700 22px ${design.family}`, art.accent, contrastOnAccent(art.accent), design.radius === 8 ? 6 : 999)
    y += 52
  }
  const titleText = art.title.trim() || '真实互动与即时结果'
  y = drawTextBlock(ctx, titleText, pad, y, textW, 54, 700, 2, art.ink, design.family) + 10
  if (art.subtitle.trim()) {
    y = drawTextBlock(ctx, art.subtitle.trim(), pad, y, textW, 28, 500, 1, art.accent, design.family) + 14
  }
  const chips = art.chips?.length ? art.chips : extractHighlights(art.body, 3)
  if (chips.length) {
    drawChipsRow(ctx, chips, pad, y, textW, art, design, false)
    y += 52
  }

  const stageTop = y + 26
  const stageBottom = height - 130
  const maxPhoneH = Math.min(820, stageBottom - stageTop - 44)
  const phoneW = Math.min(430, Math.round(maxPhoneH * .5))
  const phoneH = Math.round(phoneW / .5)
  const capA = art.captions?.[0] || '真实交互过程'
  const capB = art.captions?.[1] || '生成专属结果'

  if (primaryImg) {
    drawPhoneMockup(ctx, primaryImg, 84, stageTop + 26, phoneW, phoneH, art, capA)
  }
  const rightImg = secondaryImg || primaryImg
  if (rightImg) {
    drawPhoneMockup(ctx, rightImg, width - 84 - phoneW, stageTop, phoneW, phoneH, art, capB)
  }

  const footerText = '单文件 HTML 离线即开即玩 · 支持手机与电脑浏览器 · 一键保存结果图'
  drawSurfaceCard(ctx, pad, height - 102, textW, 58, Math.max(14, design.radius), art)
  drawTextBlock(ctx, footerText, pad + 24, height - 86, textW - 48, 22, 600, 1, art.ink, design.family)
}

function renderTutorialShowcase(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  art: Artwork,
  design: FontDesign,
  source?: HTMLImageElement,
) {
  const pad = 64
  const textW = width - pad * 2
  let y = 64

  drawPill(ctx, art.badge?.trim() || '三步即开即玩', pad, y, `700 22px ${design.family}`, art.accent, contrastOnAccent(art.accent), design.radius === 8 ? 6 : 999)
  y += 54
  y = drawTextBlock(ctx, art.title.trim() || '下载即可体验，无需安装 App', pad, y, textW, 52, 700, 2, art.ink, design.family) + 10
  if (art.subtitle.trim()) {
    y = drawTextBlock(ctx, art.subtitle.trim(), pad, y, textW, 28, 500, 1, art.accent, design.family) + 12
  }

  const bodyTop = y + 24
  const footerY = height - 122
  const phoneH = Math.min(890, footerY - bodyTop - 28)
  const phoneW = Math.min(440, Math.round(phoneH * .495))
  const phoneY = bodyTop + Math.round((footerY - bodyTop - 28 - phoneH) / 2)
  if (source) {
    drawPhoneMockup(ctx, source, pad, phoneY, phoneW, phoneH, art)
  }

  const stepX = pad + phoneW + 34
  const stepW = width - pad - stepX
  const defaultSteps: ArtworkStep[] = [
    { num: '01', title: '保存收到的 HTML 文件', desc: '下单后获得独立单文件，手机或电脑本地保存。' },
    { num: '02', title: '系统浏览器直接打开', desc: '无需下载任何软件或注册账号，点击文件即可运行。' },
    { num: '03', title: '完成体验并保存结果图', desc: '全流程自适应手机屏幕，结束后一键导出结果长图。' },
  ]
  const steps = (art.steps?.length ? art.steps : defaultSteps).slice(0, 3)
  const gap = 28
  const cardH = Math.floor((phoneH - gap * 2) / 3)
  steps.forEach((step, idx) => {
    const cy = phoneY + idx * (cardH + gap)
    drawSurfaceCard(ctx, stepX, cy, stepW, cardH, Math.max(16, design.radius), art)
    drawPill(ctx, step.num, stepX + 24, cy + 24, `700 22px ${design.family}`, art.accent, contrastOnAccent(art.accent), 10)
    const ty = drawTextBlock(ctx, step.title, stepX + 24, cy + 78, stepW - 48, 28, 700, 2, art.ink, design.family)
    drawTextBlock(ctx, step.desc, stepX + 24, ty + 8, stepW - 48, 22, 400, 3, art.ink, design.family)
  })

  drawChipsRow(ctx, ['手机可用', '电脑可用', '离线即玩', '免安装 App'], pad, footerY + 12, textW, art, design, true)
}

function renderDetailLong(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  art: Artwork,
  design: FontDesign,
  primaryImg?: HTMLImageElement,
  secondaryImg?: HTMLImageElement,
  tertiaryImg?: HTMLImageElement,
) {
  const pad = 58
  const cardW = width - pad * 2
  let y = 64

  drawPill(ctx, art.badge?.trim() || '产品详情全览', pad, y, `700 23px ${design.family}`, art.accent, contrastOnAccent(art.accent), design.radius === 8 ? 6 : 999)
  y += 56
  y = drawTextBlock(ctx, art.title.trim() || '数字产品详情', pad, y, cardW, 56, 700, 2, art.ink, design.family) + 10
  if (art.subtitle.trim()) {
    y = drawTextBlock(ctx, art.subtitle.trim(), pad, y, cardW, 29, 500, 2, art.accent, design.family) + 14
  }
  if (art.chips?.length) {
    drawChipsRow(ctx, art.chips, pad, y, cardW, art, design, false)
    y += 54
  }

  // Band 2: Side-by-side real UI showcase card
  const showcaseY = Math.max(y + 18, 355)
  const showcaseH = 910
  drawSurfaceCard(ctx, pad, showcaseY, cardW, showcaseH, Math.max(22, design.radius), art)
  drawTextBlock(ctx, '真实界面实拍展示', pad + 30, showcaseY + 26, cardW - 60, 28, 700, 1, art.ink, design.family)

  const phoneW = 398
  const phoneH = 770
  const leftPhoneX = pad + 56
  const rightPhoneX = width - pad - 56 - phoneW
  const phoneY = showcaseY + 76
  if (primaryImg) drawPhoneMockup(ctx, primaryImg, leftPhoneX, phoneY, phoneW, phoneH, art, art.captions?.[0] || '真实打开首页')
  const second = secondaryImg || primaryImg
  if (second) drawPhoneMockup(ctx, second, rightPhoneX, phoneY, phoneW, phoneH, art, art.captions?.[1] || '真实互动流程')

  // Band 3: Core highlights card
  const highlightsY = showcaseY + showcaseH + 34
  const highlightsH = 420
  drawSurfaceCard(ctx, pad, highlightsY, cardW, highlightsH, Math.max(22, design.radius), art)
  let hy = drawTextBlock(ctx, '核心亮点与产品特色', pad + 32, highlightsY + 28, cardW - 64, 32, 700, 1, art.accent, design.family) + 22
  const candidates = [
    ...extractHighlights(art.body, 4),
    ...(art.chips ?? []),
    '单文件 HTML 离线运行，手机电脑打开即玩',
    '完成后支持一键保存高清结果长图卡片',
  ]
  const rowsList = [...new Set(candidates.map(item => item.trim()).filter(Boolean))].slice(0, 4)
  rowsList.forEach((line) => {
    if (hy > highlightsY + highlightsH - 54) return
    ctx.fillStyle = art.accent
    ctx.beginPath()
    ctx.arc(pad + 42, hy + 15, 7, 0, Math.PI * 2)
    ctx.fill()
    hy = drawTextBlock(ctx, line, pad + 64, hy, cardW - 96, 26, 500, 2, art.ink, design.family) + 18
  })

  // Band 4: Result card & delivery instructions
  const resultY = highlightsY + highlightsH + 34
  const resultH = height - pad - resultY
  drawSurfaceCard(ctx, pad, resultY, cardW, resultH, Math.max(22, design.radius), art)
  const previewImg = tertiaryImg || secondaryImg || primaryImg
  const isPhoneResult = Boolean(previewImg && previewImg.height / previewImg.width >= 1.55)
  const previewW = isPhoneResult ? 320 : 360
  const previewH = isPhoneResult ? resultH - 64 : Math.min(resultH - 64, 480)
  const previewX = pad + 32
  const previewY = resultY + Math.round((resultH - previewH) / 2)
  if (previewImg) {
    if (isPhoneResult) {
      drawPhoneMockup(ctx, previewImg, previewX, previewY, previewW, previewH, art)
    } else {
      drawCardImage(ctx, previewImg, previewX, previewY, previewW, previewH, Math.max(16, design.radius), art)
    }
  }

  const infoX = previewX + previewW + 38
  const infoW = pad + cardW - 32 - infoX
  let ry = resultY + 36
  ry = drawTextBlock(ctx, '专属结果与发货说明', infoX, ry, infoW, 32, 700, 1, art.accent, design.family) + 20
  ry = drawTextBlock(ctx, '完成体验后自动生成专属分析与结果卡片，可直接保存到手机相册分享。', infoX, ry, infoW, 25, 500, 4, art.ink, design.family) + 24

  const stepList = (art.steps?.length ? art.steps : [
    { num: '1', title: '单文件交付', desc: '获得独立 HTML 文件' },
    { num: '2', title: '浏览器打开', desc: '手机电脑直接游玩' },
  ]).slice(0, 3)
  stepList.forEach((item) => {
    if (ry > resultY + resultH - 70) return
    drawPill(ctx, item.title, infoX, ry, `700 21px ${design.family}`, art.accent, contrastOnAccent(art.accent), 10)
    ry += 44
    ry = drawTextBlock(ctx, item.desc, infoX, ry, infoW, 23, 400, 2, art.ink, design.family) + 16
  })
}

function renderWideOrSquarePoster(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  art: Artwork,
  design: FontDesign,
  source?: HTMLImageElement,
) {
  if (art.size === 'landscape') {
    const pad = 64
    const hasImg = Boolean(source)
    const textW = hasImg ? Math.round(width * .50) : width - pad * 2
    let y = 78
    if (art.badge?.trim()) {
      drawPill(ctx, art.badge.trim(), pad, y, `700 22px ${design.family}`, art.accent, contrastOnAccent(art.accent), 999)
      y += 56
    }
    y = drawTextBlock(ctx, art.title.trim() || '未命名商品', pad, y, textW, 56, 700, 2, art.ink, design.family) + 14
    if (art.subtitle.trim()) {
      y = drawTextBlock(ctx, art.subtitle.trim(), pad, y, textW, 30, 500, 2, art.accent, design.family) + 18
    }
    if (art.body.trim()) {
      drawTextBlock(ctx, art.body.trim(), pad, y, textW, 25, 400, 5, art.ink, design.family)
    }
    if (source) {
      const rightX = pad + textW + 48
      const rightW = width - pad - rightX
      const rightH = height - pad * 2
      if (source.height / source.width >= 1.5) {
        const phoneH = Math.min(760, rightH)
        const phoneW = Math.min(rightW, Math.round(phoneH * .5))
        drawPhoneMockup(ctx, source, rightX + Math.round((rightW - phoneW) / 2), Math.round((height - phoneH) / 2), phoneW, phoneH, art)
      } else {
        drawCardImage(ctx, source, rightX, pad + 32, rightW, rightH - 64, Math.max(16, design.radius), art)
      }
    }
    return
  }

  // 1:1 square
  const pad = 58
  const textW = width - pad * 2
  let y = 54
  if (art.badge?.trim()) {
    drawPill(ctx, art.badge.trim(), pad, y, `700 20px ${design.family}`, art.accent, contrastOnAccent(art.accent), 999)
    y += 48
  }
  y = drawTextBlock(ctx, art.title.trim() || '未命名商品', pad, y, textW, 48, 700, 2, art.ink, design.family) + 8
  if (art.subtitle.trim()) {
    y = drawTextBlock(ctx, art.subtitle.trim(), pad, y, textW, 26, 500, 1, art.accent, design.family) + 10
  }
  const zoneTop = y + 16
  const zoneH = height - pad - zoneTop
  if (source) {
    if (source.height / source.width >= 1.5) {
      const phoneH = Math.min(680, zoneH)
      const phoneW = Math.round(phoneH * .5)
      drawPhoneMockup(ctx, source, Math.round((width - phoneW) / 2), zoneTop + Math.round((zoneH - phoneH) / 2), phoneW, phoneH, art)
    } else {
      drawCardImage(ctx, source, pad, zoneTop, textW, zoneH, Math.max(16, design.radius), art)
    }
  }
}

export async function renderArtwork(art: Artwork) {
  const [width, height] = sizes[art.size]
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('浏览器不支持 Canvas。')
  const design = designFor(art.template)

  const [source, secondaryImg, tertiaryImg] = await Promise.all([
    art.image && imagePattern.test(art.image) ? imageFrom(art.image) : Promise.resolve(undefined),
    art.secondaryImage && imagePattern.test(art.secondaryImage) ? imageFrom(art.secondaryImage) : Promise.resolve(undefined),
    art.tertiaryImage && imagePattern.test(art.tertiaryImage) ? imageFrom(art.tertiaryImage) : Promise.resolve(undefined),
  ])

  drawAmbientBackground(context, width, height, art, design)

  const variant = art.variant ?? (art.size === 'detail' ? 'detail' : 'poster')
  if (art.size === 'detail' || variant === 'detail') {
    renderDetailLong(context, width, height, art, design, source, secondaryImg, tertiaryImg)
  } else if (art.size === 'square' || art.size === 'landscape') {
    renderWideOrSquarePoster(context, width, height, art, design, source)
  } else if (variant === 'dual') {
    renderDualShowcase(context, width, height, art, design, source, secondaryImg)
  } else if (variant === 'tutorial') {
    renderTutorialShowcase(context, width, height, art, design, source)
  } else {
    renderPortraitPoster(context, width, height, art, design, source)
  }

  return canvas.toDataURL('image/png')
}

export function downloadPng(data: string, name: string) {
  const link = document.createElement('a')
  link.href = data
  link.download = name
  document.body.append(link)
  link.click()
  link.remove()
}

export function inspectDataImage(dataUrl: string): { ext: string; bytes: number; width?: number; height?: number } {
  const match = dataUrl.match(/^data:image\/([a-z0-9+.-]+);base64,([a-z0-9+/=\s]+)$/i)
  if (!match) return { ext: 'png', bytes: 0 }
  const mime = match[1].toLowerCase()
  const ext = mime === 'jpeg' ? 'jpg' : mime === 'svg+xml' ? 'svg' : mime
  const payload = match[2].replace(/\s+/g, '')
  const padding = payload.endsWith('==') ? 2 : payload.endsWith('=') ? 1 : 0
  const bytes = Math.max(0, Math.floor((payload.length * 3) / 4) - padding)
  if (mime === 'png' && payload.length >= 32) {
    try {
      const header = atob(payload.slice(0, 36))
      if (header.length >= 24 && header.charCodeAt(0) === 0x89 && header.slice(1, 4) === 'PNG') {
        const u32 = (offset: number) => (
          ((header.charCodeAt(offset) & 0xff) << 24) |
          ((header.charCodeAt(offset + 1) & 0xff) << 16) |
          ((header.charCodeAt(offset + 2) & 0xff) << 8) |
          (header.charCodeAt(offset + 3) & 0xff)
        ) >>> 0
        return { ext, bytes, width: u32(16), height: u32(20) }
      }
    } catch { /* Ignore invalid PNG header base64 slices. */ }
  }
  return { ext, bytes }
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}
