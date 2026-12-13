import type { Product } from '../../schema'
import {
  coverCropRect,
  hexToRgba,
  isDarkColor,
  mixHex,
  pickReadableColor,
  POSTER_HEIGHT,
  POSTER_WIDTH,
  truncateText,
  type PosterLayout,
  type PosterMetric,
  type Rect,
} from './layout'
import type { ShareStyleRecipe } from './styles'

export const FONT_STACKS = {
  serif: '"Songti SC", "Noto Serif CJK SC", "Source Han Serif SC", SimSun, serif',
  sans: '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", system-ui, sans-serif',
  mono: 'ui-monospace, "SF Mono", Consolas, "PingFang SC", "Microsoft YaHei", monospace',
} as const

export function resolveFontFamily(mode: 'inherit' | 'serif' | 'sans' | 'mono', bodyFont: Product['theme']['font']): string {
  if (mode === 'inherit') return FONT_STACKS[bodyFont]
  return FONT_STACKS[mode]
}

export async function decodeImage(source: string): Promise<HTMLImageElement | null> {
  if (!/^data:image\/(?:png|jpeg|webp|gif|avif);base64,/i.test(source)) return null
  const img = new Image()
  img.src = source
  try {
    await img.decode()
    if (!img.width || !img.height) return null
    return img
  } catch {
    return null
  }
}

function traceChamferRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, cut: number) {
  const c = Math.min(cut, w * 0.2, h * 0.2)
  ctx.beginPath()
  ctx.moveTo(x + c, y)
  ctx.lineTo(x + w - c, y)
  ctx.lineTo(x + w, y + c)
  ctx.lineTo(x + w, y + h - c)
  ctx.lineTo(x + w - c, y + h)
  ctx.lineTo(x + c, y + h)
  ctx.lineTo(x, y + h - c)
  ctx.lineTo(x, y + c)
  ctx.closePath()
}

function traceOrganicRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const r1 = Math.min(r * 1.1, w * 0.25, h * 0.25)
  const r2 = Math.min(r * 0.72, w * 0.25, h * 0.25)
  ctx.beginPath()
  ctx.moveTo(x + r1, y)
  ctx.lineTo(x + w - r2, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + r2)
  ctx.lineTo(x + w, y + h - r1)
  ctx.quadraticCurveTo(x + w, y + h, x + w - r1, y + h)
  ctx.lineTo(x + r2, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - r2)
  ctx.lineTo(x, y + r1)
  ctx.quadraticCurveTo(x, y, x + r1, y)
  ctx.closePath()
}

function traceArchPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, bottomRadius = 12) {
  const archH = Math.min(h * 0.36, w * 0.32, 165)
  const br = Math.min(bottomRadius, w * 0.15, (h - archH) * 0.5)
  const cpOffset = w * 0.22
  ctx.beginPath()
  ctx.moveTo(x, y + archH)
  ctx.bezierCurveTo(x, y + archH * 0.28, x + cpOffset, y, x + w / 2, y)
  ctx.bezierCurveTo(x + w - cpOffset, y, x + w, y + archH * 0.28, x + w, y + archH)
  ctx.lineTo(x + w, y + h - br)
  if (br > 0) ctx.quadraticCurveTo(x + w, y + h, x + w - br, y + h)
  else ctx.lineTo(x + w, y + h)
  ctx.lineTo(x + br, y + h)
  if (br > 0) ctx.quadraticCurveTo(x, y + h, x, y + h - br)
  else ctx.lineTo(x, y + h)
  ctx.closePath()
}

function traceOuterPath(ctx: CanvasRenderingContext2D, rect: Rect, recipe: ShareStyleRecipe) {
  if (recipe.outerCorner === 'chamfer') {
    traceChamferRect(ctx, rect.x, rect.y, rect.width, rect.height, 26)
  } else if (recipe.outerCorner === 'organic') {
    traceOrganicRect(ctx, rect.x, rect.y, rect.width, rect.height, recipe.outerRadius)
  } else if (recipe.outerCorner === 'square' || recipe.outerRadius <= 0) {
    ctx.beginPath()
    ctx.rect(rect.x, rect.y, rect.width, rect.height)
  } else {
    ctx.beginPath()
    ctx.roundRect(rect.x, rect.y, rect.width, rect.height, recipe.outerRadius)
  }
}

function traceHeroPath(ctx: CanvasRenderingContext2D, rect: Rect, recipe: ShareStyleRecipe, radius: number) {
  if (recipe.heroShape === 'arch') {
    traceArchPath(ctx, rect.x, rect.y, rect.width, rect.height, recipe.id === 'tarot' ? 6 : 16)
  } else if (recipe.heroShape === 'chamfer') {
    traceChamferRect(ctx, rect.x, rect.y, rect.width, rect.height, 22)
  } else if (recipe.heroShape === 'sticker') {
    traceOrganicRect(ctx, rect.x, rect.y, rect.width, rect.height, 26)
  } else if (recipe.heroShape === 'sharp' || recipe.heroShape === 'editorial-full' || recipe.heroShape === 'pixel-bevel') {
    ctx.beginPath()
    ctx.rect(rect.x, rect.y, rect.width, rect.height)
  } else {
    ctx.beginPath()
    ctx.roundRect(rect.x, rect.y, rect.width, rect.height, Math.max(4, radius))
  }
}

function drawFourPointStar(ctx: CanvasRenderingContext2D, cx: number, cy: number, outer: number, inner: number) {
  ctx.beginPath()
  for (let i = 0; i < 8; i++) {
    const angle = (i * Math.PI) / 4 - Math.PI / 2
    const r = i % 2 === 0 ? outer : inner
    const px = cx + Math.cos(angle) * r
    const py = cy + Math.sin(angle) * r
    if (i === 0) ctx.moveTo(px, py)
    else ctx.lineTo(px, py)
  }
  ctx.closePath()
}

export function drawBackdropLayer(
  ctx: CanvasRenderingContext2D,
  theme: Product['theme'],
  recipe: ShareStyleRecipe,
  backdropImg: HTMLImageElement | null,
) {
  ctx.fillStyle = theme.background
  ctx.fillRect(0, 0, POSTER_WIDTH, POSTER_HEIGHT)

  if (backdropImg) {
    const crop = coverCropRect(backdropImg.width, backdropImg.height, POSTER_WIDTH, POSTER_HEIGHT)
    ctx.drawImage(backdropImg, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, POSTER_WIDTH, POSTER_HEIGHT)
    const grad = ctx.createLinearGradient(0, 0, 0, POSTER_HEIGHT)
    grad.addColorStop(0, hexToRgba(theme.background, 0.56))
    grad.addColorStop(0.5, hexToRgba(theme.background, 0.44))
    grad.addColorStop(1, hexToRgba(theme.background, 0.68))
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, POSTER_WIDTH, POSTER_HEIGHT)
    return
  }

  switch (recipe.backdropPattern) {
    case 'aura': {
      const g1 = ctx.createRadialGradient(POSTER_WIDTH * 0.82, POSTER_HEIGHT * 0.14, 24, POSTER_WIDTH * 0.82, POSTER_HEIGHT * 0.14, POSTER_WIDTH * 0.72)
      g1.addColorStop(0, hexToRgba(theme.primary, 0.22))
      g1.addColorStop(1, 'transparent')
      ctx.fillStyle = g1
      ctx.fillRect(0, 0, POSTER_WIDTH, POSTER_HEIGHT)

      const g2 = ctx.createRadialGradient(POSTER_WIDTH * 0.16, POSTER_HEIGHT * 0.88, 24, POSTER_WIDTH * 0.16, POSTER_HEIGHT * 0.88, POSTER_WIDTH * 0.65)
      g2.addColorStop(0, hexToRgba(theme.secondary, 0.16))
      g2.addColorStop(1, 'transparent')
      ctx.fillStyle = g2
      ctx.fillRect(0, 0, POSTER_WIDTH, POSTER_HEIGHT)
      break
    }
    case 'paper': {
      const sheen = ctx.createLinearGradient(0, 0, POSTER_WIDTH, POSTER_HEIGHT)
      sheen.addColorStop(0, 'rgba(255,255,255,0.12)')
      sheen.addColorStop(0.5, 'transparent')
      sheen.addColorStop(1, 'rgba(136,93,56,0.08)')
      ctx.fillStyle = sheen
      ctx.fillRect(0, 0, POSTER_WIDTH, POSTER_HEIGHT)
      break
    }
    case 'dots': {
      ctx.fillStyle = hexToRgba(theme.border, 0.24)
      for (let x = 28; x < POSTER_WIDTH; x += 32) {
        for (let y = 28; y < POSTER_HEIGHT; y += 32) {
          ctx.beginPath()
          ctx.arc(x, y, 2.2, 0, Math.PI * 2)
          ctx.fill()
        }
      }
      const dot1 = ctx.createRadialGradient(120, 210, 0, 120, 210, 180)
      dot1.addColorStop(0, hexToRgba(theme.secondary, 0.14))
      dot1.addColorStop(1, 'transparent')
      ctx.fillStyle = dot1
      ctx.fillRect(0, 0, POSTER_WIDTH, POSTER_HEIGHT)
      break
    }
    case 'tiles': {
      ctx.strokeStyle = hexToRgba(theme.border, 0.25)
      ctx.lineWidth = 1
      for (let x = 24; x < POSTER_WIDTH; x += 24) {
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, POSTER_HEIGHT); ctx.stroke()
      }
      for (let y = 24; y < POSTER_HEIGHT; y += 24) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(POSTER_WIDTH, y); ctx.stroke()
      }
      break
    }
    case 'starfield': {
      const gTop = ctx.createRadialGradient(POSTER_WIDTH * 0.5, 80, 20, POSTER_WIDTH * 0.5, 80, POSTER_WIDTH * 0.72)
      gTop.addColorStop(0, hexToRgba(theme.border, 0.42))
      gTop.addColorStop(1, 'transparent')
      ctx.fillStyle = gTop
      ctx.fillRect(0, 0, POSTER_WIDTH, POSTER_HEIGHT)

      const gBot = ctx.createRadialGradient(POSTER_WIDTH * 0.2, POSTER_HEIGHT * 0.84, 12, POSTER_WIDTH * 0.2, POSTER_HEIGHT * 0.84, 480)
      gBot.addColorStop(0, hexToRgba(theme.primary, 0.14))
      gBot.addColorStop(1, 'transparent')
      ctx.fillStyle = gBot
      ctx.fillRect(0, 0, POSTER_WIDTH, POSTER_HEIGHT)

      ctx.fillStyle = hexToRgba(theme.secondary, 0.45)
      for (const [sx, sy, sr] of [[96, 120, 7], [978, 175, 6], [92, 1240, 6], [986, 1290, 8], [540, 22, 7]]) {
        drawFourPointStar(ctx, sx, sy, sr, sr * 0.32)
        ctx.fill()
      }
      break
    }
    case 'pop-diagonal': {
      ctx.fillStyle = hexToRgba(theme.secondary, 0.14)
      ctx.beginPath()
      ctx.moveTo(POSTER_WIDTH * 0.62, 0)
      ctx.lineTo(POSTER_WIDTH, 0)
      ctx.lineTo(POSTER_WIDTH, POSTER_HEIGHT)
      ctx.lineTo(POSTER_WIDTH * 0.34, POSTER_HEIGHT)
      ctx.closePath()
      ctx.fill()

      ctx.fillStyle = hexToRgba(theme.primary, 0.12)
      for (let x = 22; x < POSTER_WIDTH; x += 38) {
        for (let y = 22; y < POSTER_HEIGHT; y += 38) {
          ctx.fillRect(x, y, 3, 3)
        }
      }
      break
    }
    case 'botanical-mist': {
      const b1 = ctx.createRadialGradient(POSTER_WIDTH * 0.92, 40, 10, POSTER_WIDTH * 0.92, 40, 560)
      b1.addColorStop(0, hexToRgba(theme.secondary, 0.22))
      b1.addColorStop(1, 'transparent')
      ctx.fillStyle = b1
      ctx.fillRect(0, 0, POSTER_WIDTH, POSTER_HEIGHT)

      const b2 = ctx.createRadialGradient(40, POSTER_HEIGHT * 0.94, 10, 40, POSTER_HEIGHT * 0.94, 520)
      b2.addColorStop(0, hexToRgba(theme.border, 0.28))
      b2.addColorStop(1, 'transparent')
      ctx.fillStyle = b2
      ctx.fillRect(0, 0, POSTER_WIDTH, POSTER_HEIGHT)
      break
    }
    case 'grid': {
      ctx.strokeStyle = hexToRgba(theme.border, 0.34)
      ctx.lineWidth = 1
      for (let x = 32; x < POSTER_WIDTH; x += 32) {
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, POSTER_HEIGHT); ctx.stroke()
      }
      for (let y = 32; y < POSTER_HEIGHT; y += 32) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(POSTER_WIDTH, y); ctx.stroke()
      }
      const glow = ctx.createRadialGradient(POSTER_WIDTH * 0.5, 160, 10, POSTER_WIDTH * 0.5, 160, 540)
      glow.addColorStop(0, hexToRgba(theme.primary, 0.16))
      glow.addColorStop(1, 'transparent')
      ctx.fillStyle = glow
      ctx.fillRect(0, 0, POSTER_WIDTH, POSTER_HEIGHT)
      break
    }
    case 'none':
    default:
      break
  }
}

export function drawOuterFrame(
  ctx: CanvasRenderingContext2D,
  theme: Product['theme'],
  recipe: ShareStyleRecipe,
  layout: PosterLayout,
  hasBackdropImage: boolean,
) {
  const { outer, headerBar } = layout
  const borderInk = recipe.id === 'illustrated' || recipe.id === 'pixel' || recipe.id === 'dopamine'
    ? theme.textColor
    : recipe.id === 'tarot'
      ? theme.secondary
      : theme.border

  if (recipe.offsetShadow > 0) {
    ctx.save()
    ctx.translate(recipe.offsetShadow, recipe.offsetShadow)
    traceOuterPath(ctx, outer, recipe)
    ctx.fillStyle = recipe.id === 'illustrated' ? hexToRgba(theme.secondary, 0.58) : borderInk
    ctx.fill()
    ctx.restore()
  }

  ctx.save()
  if (recipe.softShadow) {
    const dark = isDarkColor(theme.background)
    ctx.shadowColor = dark ? 'rgba(0,0,0,0.45)' : hexToRgba(theme.textColor, 0.13)
    ctx.shadowBlur = 34
    ctx.shadowOffsetY = 12
  }
  traceOuterPath(ctx, outer, recipe)
  ctx.fillStyle = hasBackdropImage ? hexToRgba(theme.surface, 0.90) : theme.surface
  ctx.fill()
  ctx.restore()

  if (recipe.outerBorderWidth > 0) {
    traceOuterPath(ctx, outer, recipe)
    ctx.strokeStyle = recipe.id === 'archive' ? hexToRgba(theme.border, 0.9) : borderInk
    ctx.lineWidth = recipe.outerBorderWidth
    ctx.stroke()
  }

  if (recipe.mastheadStripe) {
    ctx.fillStyle = theme.primary
    ctx.fillRect(outer.x, outer.y, outer.width, 12)
  }

  if (recipe.topAccentRule) {
    ctx.fillStyle = theme.textColor
    ctx.fillRect(outer.x, outer.y, outer.width, 6)
  }

  if (recipe.doubleFrame) {
    const inset = 14
    const innerRect = {
      x: outer.x + inset,
      y: outer.y + inset,
      width: outer.width - inset * 2,
      height: outer.height - inset * 2,
    }
    const innerRecipe = { ...recipe, outerRadius: Math.max(0, recipe.outerRadius - 6) }
    traceOuterPath(ctx, innerRect, innerRecipe)
    ctx.strokeStyle = hexToRgba(recipe.id === 'tarot' ? theme.primary : theme.secondary, 0.45)
    ctx.lineWidth = 1.5
    ctx.stroke()
  }

  if (headerBar) {
    ctx.save()
    traceOuterPath(ctx, outer, recipe)
    ctx.clip()
    if (recipe.headerBarStyle === 'pixel-os') {
      ctx.fillStyle = theme.textColor
      ctx.fillRect(headerBar.x, headerBar.y, headerBar.width, headerBar.height)
      ctx.fillStyle = theme.surface
      ctx.font = `700 20px ${FONT_STACKS.mono}`
      ctx.textBaseline = 'middle'
      ctx.fillText(recipe.headerBarText, headerBar.x + 24, headerBar.y + headerBar.height / 2)
      const box = 16
      const boxY = headerBar.y + (headerBar.height - box) / 2
      for (let i = 0; i < 3; i++) {
        ctx.strokeStyle = theme.surface
        ctx.lineWidth = 2
        ctx.strokeRect(headerBar.x + headerBar.width - 28 - i * 26 - box, boxY, box, box)
      }
    } else if (recipe.headerBarStyle === 'cyber-hud') {
      ctx.fillStyle = mixHex(theme.surface, theme.background, 0.45)
      ctx.fillRect(headerBar.x, headerBar.y, headerBar.width, headerBar.height)
      ctx.strokeStyle = theme.border
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.moveTo(headerBar.x, headerBar.y + headerBar.height)
      ctx.lineTo(headerBar.x + headerBar.width, headerBar.y + headerBar.height)
      ctx.stroke()
      ctx.fillStyle = theme.primary
      ctx.font = `700 18px ${FONT_STACKS.mono}`
      ctx.textBaseline = 'middle'
      ctx.fillText(recipe.headerBarText, headerBar.x + 34, headerBar.y + headerBar.height / 2)
      const dotX = headerBar.x + headerBar.width - 122
      ctx.beginPath()
      ctx.arc(dotX, headerBar.y + headerBar.height / 2, 5, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = theme.secondary
      ctx.fillText('ONLINE', dotX + 14, headerBar.y + headerBar.height / 2)
    }
    ctx.restore()
  }

  // Subtle corner accents
  if (recipe.cornerAccent === 'brass-corners') {
    const pad = 26
    const len = 24
    ctx.strokeStyle = theme.secondary
    ctx.lineWidth = 2
    for (const [cx, cy, dx, dy] of [
      [outer.x + pad, outer.y + pad, 1, 1],
      [outer.x + outer.width - pad, outer.y + pad, -1, 1],
      [outer.x + pad, outer.y + outer.height - pad, 1, -1],
      [outer.x + outer.width - pad, outer.y + outer.height - pad, -1, -1],
    ]) {
      ctx.beginPath()
      ctx.moveTo(cx + dx * len, cy)
      ctx.lineTo(cx, cy)
      ctx.lineTo(cx, cy + dy * len)
      ctx.stroke()
    }
  } else if (recipe.cornerAccent === 'stars') {
    const cx = outer.x + outer.width / 2
    ctx.fillStyle = theme.surface
    ctx.fillRect(cx - 26, outer.y + 4, 52, 22)
    ctx.fillStyle = theme.primary
    drawFourPointStar(ctx, cx, outer.y + 14, 12, 4)
    ctx.fill()
  } else if (recipe.cornerAccent === 'flower') {
    ctx.save()
    ctx.translate(layout.header.x + layout.header.width - 22, layout.footerTextY + 12)
    ctx.rotate(0.2)
    ctx.fillStyle = theme.primary
    ctx.font = `700 32px ${FONT_STACKS.sans}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText('✿', 0, 0)
    ctx.restore()
  } else if (recipe.cornerAccent === 'starburst') {
    ctx.save()
    ctx.translate(layout.header.x + layout.header.width - 22, layout.footerTextY + 12)
    ctx.rotate(0.2)
    ctx.fillStyle = theme.secondary
    ctx.font = `900 34px ${FONT_STACKS.sans}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText('✳', 0, 0)
    ctx.restore()
  } else if (recipe.cornerAccent === 'leaf') {
    ctx.save()
    ctx.translate(layout.header.x + layout.header.width - 26, layout.footerTextY + 12)
    ctx.rotate(0.32)
    ctx.strokeStyle = hexToRgba(theme.primary, 0.38)
    ctx.lineWidth = 1.75
    ctx.beginPath()
    ctx.moveTo(0, -13)
    ctx.quadraticCurveTo(12, -2, 0, 13)
    ctx.quadraticCurveTo(-12, -2, 0, -13)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(0, -9)
    ctx.lineTo(0, 12)
    ctx.stroke()
    ctx.restore()
  } else if (recipe.cornerAccent === 'swiss-mark') {
    ctx.fillStyle = theme.primary
    ctx.fillRect(outer.x + 28, outer.y + 28, 12, 12)
  }
}

function drawBadge(
  ctx: CanvasRenderingContext2D,
  label: string,
  centerX: number | undefined,
  rightX: number,
  centerY: number,
  theme: Product['theme'],
  recipe: ShareStyleRecipe,
  family: string,
): number {
  const display = recipe.badgeStyle === 'cyber-bracket' ? `[ ${label} ]` : label
  const fontFamily = recipe.headingMode === 'mono' || recipe.badgeStyle === 'inverted-square' || recipe.badgeStyle === 'cyber-bracket'
    ? FONT_STACKS.mono
    : family
  ctx.font = `700 23px ${fontFamily}`
  const textWidth = ctx.measureText(display).width
  const padX = recipe.badgeStyle === 'underline' || recipe.badgeStyle === 'linen-underline' ? 12 : 24
  const badgeW = Math.min(340, Math.round(textWidth + padX * 2))
  const badgeH = 44
  const x = centerX !== undefined ? Math.round(centerX - badgeW / 2) : rightX - badgeW
  const y = Math.round(centerY - badgeH / 2)

  ctx.save()
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'center'

  switch (recipe.badgeStyle) {
    case 'seal': {
      ctx.fillStyle = theme.primary
      ctx.beginPath()
      ctx.roundRect(x, y, badgeW, badgeH, 5)
      ctx.fill()
      ctx.strokeStyle = hexToRgba(theme.buttonText, 0.45)
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.roundRect(x + 4, y + 4, badgeW - 8, badgeH - 8, 3)
      ctx.stroke()
      ctx.fillStyle = theme.buttonText
      ctx.fillText(display, x + badgeW / 2, centerY, badgeW - 18)
      break
    }
    case 'underline':
    case 'linen-underline': {
      const ink = pickReadableColor(theme.surface, [theme.primary, theme.textColor])
      ctx.strokeStyle = ink
      ctx.lineWidth = recipe.badgeStyle === 'underline' ? 2.5 : 1.5
      ctx.beginPath()
      ctx.moveTo(x + 6, y + badgeH - 4)
      ctx.lineTo(x + badgeW - 6, y + badgeH - 4)
      ctx.stroke()
      ctx.fillStyle = ink
      ctx.fillText(display, x + badgeW / 2, centerY - 2, badgeW - 14)
      break
    }
    case 'sticker-pill': {
      ctx.fillStyle = theme.textColor
      ctx.beginPath()
      ctx.roundRect(x + 3, y + 3, badgeW, badgeH, 22)
      ctx.fill()
      ctx.fillStyle = mixHex(theme.surface, theme.secondary, 0.16)
      ctx.strokeStyle = theme.textColor
      ctx.lineWidth = 2.5
      ctx.beginPath()
      ctx.roundRect(x, y, badgeW, badgeH, 22)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = theme.textColor
      ctx.fillText(display, x + badgeW / 2, centerY, badgeW - 20)
      break
    }
    case 'inverted-square': {
      ctx.fillStyle = theme.textColor
      ctx.fillRect(x, y, badgeW, badgeH)
      ctx.fillStyle = theme.surface
      ctx.fillText(display, x + badgeW / 2, centerY, badgeW - 18)
      break
    }
    case 'pixel-box': {
      ctx.fillStyle = theme.textColor
      ctx.fillRect(x + 4, y + 4, badgeW, badgeH)
      ctx.fillStyle = theme.surface
      ctx.strokeStyle = theme.textColor
      ctx.lineWidth = 3
      ctx.fillRect(x, y, badgeW, badgeH)
      ctx.strokeRect(x, y, badgeW, badgeH)
      ctx.fillStyle = theme.textColor
      ctx.fillText(display, x + badgeW / 2, centerY, badgeW - 18)
      break
    }
    case 'ritual-crest': {
      ctx.fillStyle = hexToRgba(theme.primary, 0.14)
      ctx.strokeStyle = theme.primary
      ctx.lineWidth = 1.5
      ctx.strokeRect(x, y, badgeW, badgeH)
      ctx.fillRect(x, y, badgeW, badgeH)
      ctx.fillStyle = theme.secondary
      ctx.fillText(display, x + badgeW / 2, centerY, badgeW - 22)
      break
    }
    case 'pop-sticker': {
      ctx.translate(x + badgeW / 2, centerY)
      ctx.rotate(-0.04)
      ctx.fillStyle = theme.textColor
      ctx.fillRect(-badgeW / 2 + 4, -badgeH / 2 + 4, badgeW, badgeH)
      ctx.fillStyle = theme.secondary
      ctx.strokeStyle = theme.textColor
      ctx.lineWidth = 3
      ctx.fillRect(-badgeW / 2, -badgeH / 2, badgeW, badgeH)
      ctx.strokeRect(-badgeW / 2, -badgeH / 2, badgeW, badgeH)
      ctx.fillStyle = '#ffffff'
      ctx.fillText(display, 0, 0, badgeW - 20)
      break
    }
    case 'capsule': {
      const ink = pickReadableColor(theme.surface, [theme.primary, theme.textColor])
      ctx.fillStyle = hexToRgba(theme.primary, 0.12)
      ctx.strokeStyle = ink
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.roundRect(x, y, badgeW, badgeH, 22)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = ink
      ctx.fillText(display, x + badgeW / 2, centerY, badgeW - 20)
      break
    }
    case 'cyber-bracket': {
      const ink = pickReadableColor(theme.surface, [theme.secondary, theme.primary, theme.textColor])
      ctx.fillStyle = hexToRgba(theme.primary, 0.14)
      ctx.strokeStyle = theme.primary
      ctx.lineWidth = 1.5
      ctx.fillRect(x, y, badgeW, badgeH)
      ctx.strokeRect(x, y, badgeW, badgeH)
      ctx.fillStyle = ink
      ctx.fillText(display, x + badgeW / 2, centerY, badgeW - 18)
      break
    }
  }
  ctx.restore()
  return badgeW
}

export function drawHeader(
  ctx: CanvasRenderingContext2D,
  productName: string,
  badge: string | undefined,
  theme: Product['theme'],
  recipe: ShareStyleRecipe,
  layout: PosterLayout,
  bodyFamily: string,
  headingFamily: string,
) {
  const { header } = layout
  const accentInk = pickReadableColor(theme.surface, [theme.secondary, theme.primary, theme.textColor])
  const titleInk = pickReadableColor(theme.surface, [theme.textColor, theme.secondary])

  if (recipe.centeredHeader) {
    ctx.save()
    ctx.textAlign = 'center'
    ctx.textBaseline = 'top'
    ctx.font = `600 28px ${headingFamily}`
    ctx.fillStyle = accentInk
    const lines = truncateText(t => ctx.measureText(t).width, productName || '数字产品', 1, header.width - 40)
    ctx.fillText(lines[0] || '数字产品', header.x + header.width / 2, header.y + 4)
    if (badge) {
      drawBadge(ctx, badge, header.x + header.width / 2, header.x + header.width, layout.badgeCenterY, theme, recipe, bodyFamily)
    }
    ctx.restore()
    return
  }

  let badgeW = 0
  if (badge) {
    badgeW = drawBadge(ctx, badge, undefined, header.x + header.width, layout.badgeCenterY, theme, recipe, bodyFamily)
  }

  const maxTitleW = Math.max(180, header.width - (badgeW > 0 ? badgeW + 24 : 0))
  ctx.save()
  ctx.textAlign = 'start'
  ctx.textBaseline = 'top'

  if (recipe.headerTag) {
    ctx.font = `700 16px ${recipe.headingMode === 'mono' ? FONT_STACKS.mono : bodyFamily}`
    ctx.fillStyle = pickReadableColor(theme.surface, [theme.primary, theme.secondary, theme.textColor], 3.2)
    ctx.fillText(recipe.headerTag, header.x, header.y)
  } else {
    ctx.fillStyle = theme.primary
    ctx.fillRect(header.x, header.y + 4, 56, 5)
  }

  ctx.font = `600 28px ${bodyFamily}`
  ctx.fillStyle = titleInk
  const nameLines = truncateText(t => ctx.measureText(t).width, productName || '数字产品', 1, maxTitleW)
  ctx.fillText(nameLines[0] || '数字产品', header.x, header.y + 24)
  ctx.restore()
}

export function drawHeroSection(
  ctx: CanvasRenderingContext2D,
  heroImg: HTMLImageElement | null,
  fallbackText: string,
  theme: Product['theme'],
  recipe: ShareStyleRecipe,
  layout: PosterLayout,
  headingFamily: string,
  bodyFamily: string,
) {
  const { hero } = layout
  const pad = recipe.heroTilted ? 10 : 0
  const plate: Rect = {
    x: hero.x + pad,
    y: hero.y + pad,
    width: hero.width - pad * 2,
    height: hero.height - pad * 2,
  }
  const plateRadius = Math.min(28, theme.tokens.imageRadius * 2)

  ctx.save()
  if (recipe.heroTilted) {
    const cx = plate.x + plate.width / 2
    const cy = plate.y + plate.height / 2
    ctx.translate(cx, cy)
    ctx.rotate(-0.018)
    ctx.translate(-cx, -cy)
  }

  if (recipe.heroBorder === 'bold-offset') {
    ctx.fillStyle = theme.secondary
    ctx.fillRect(plate.x + 10, plate.y + 10, plate.width, plate.height)
  } else if (recipe.heroBorder === 'sticker-mat') {
    ctx.fillStyle = hexToRgba(theme.secondary, 0.35)
    traceOrganicRect(ctx, plate.x + 7, plate.y + 8, plate.width, plate.height, 26)
    ctx.fill()
  }

  const innerInset = recipe.heroBorder === 'double-brass' || recipe.heroBorder === 'sticker-mat' || recipe.heroBorder === 'pixel-double' ? 8 : 0
  const artRect: Rect = {
    x: plate.x + innerInset,
    y: plate.y + innerInset,
    width: plate.width - innerInset * 2,
    height: plate.height - innerInset * 2,
  }

  if (innerInset > 0) {
    traceHeroPath(ctx, plate, recipe, plateRadius)
    ctx.fillStyle = recipe.heroBorder === 'sticker-mat' ? '#ffffff' : theme.background
    ctx.fill()
  }

  if (heroImg) {
    ctx.save()
    traceHeroPath(ctx, artRect, recipe, Math.max(0, plateRadius - 6))
    ctx.clip()
    const crop = coverCropRect(heroImg.width, heroImg.height, artRect.width, artRect.height)
    ctx.drawImage(heroImg, crop.sx, crop.sy, crop.sw, crop.sh, artRect.x, artRect.y, artRect.width, artRect.height)

    if (recipe.id === 'archive' || recipe.id === 'tarot') {
      const vig = ctx.createLinearGradient(0, artRect.y + artRect.height * 0.6, 0, artRect.y + artRect.height)
      vig.addColorStop(0, 'transparent')
      vig.addColorStop(1, hexToRgba(theme.background, 0.36))
      ctx.fillStyle = vig
      ctx.fillRect(artRect.x, artRect.y, artRect.width, artRect.height)
    } else if (recipe.id === 'cyber') {
      ctx.fillStyle = hexToRgba(theme.primary, 0.08)
      for (let sy = artRect.y; sy < artRect.y + artRect.height; sy += 6) {
        ctx.fillRect(artRect.x, sy, artRect.width, 1)
      }
    }
    ctx.restore()
  } else {
    // Decorative theme centerpiece when no image is present (never an empty placeholder box)
    ctx.save()
    traceHeroPath(ctx, artRect, recipe, Math.max(0, plateRadius - 6))
    ctx.fillStyle = mixHex(theme.surface, theme.background, 0.45)
    ctx.fill()
    ctx.clip()

    const cx = artRect.x + artRect.width / 2
    const cy = artRect.y + artRect.height / 2
    const motifGlow = ctx.createRadialGradient(cx, cy, 10, cx, cy, artRect.width * 0.48)
    motifGlow.addColorStop(0, hexToRgba(theme.primary, 0.16))
    motifGlow.addColorStop(1, 'transparent')
    ctx.fillStyle = motifGlow
    ctx.fillRect(artRect.x, artRect.y, artRect.width, artRect.height)

    const emblemY = artRect.y + artRect.height * 0.36
    const motifInk = pickReadableColor(theme.background, [theme.secondary, theme.primary, theme.textColor])

    if (recipe.id === 'tarot' || recipe.id === 'archive') {
      ctx.strokeStyle = hexToRgba(motifInk, 0.55)
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.arc(cx, emblemY, 44, 0, Math.PI * 2)
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(cx, emblemY, 32, 0, Math.PI * 2)
      ctx.stroke()
      ctx.fillStyle = motifInk
      drawFourPointStar(ctx, cx, emblemY, 20, 6)
      ctx.fill()
    } else if (recipe.id === 'cyber') {
      ctx.strokeStyle = hexToRgba(theme.secondary, 0.5)
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.arc(cx, emblemY, 34, 0, Math.PI * 2)
      ctx.stroke()
      ctx.strokeStyle = theme.primary
      ctx.beginPath()
      ctx.arc(cx, emblemY, 18, 0, Math.PI * 2)
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(cx - 48, emblemY); ctx.lineTo(cx - 24, emblemY)
      ctx.moveTo(cx + 24, emblemY); ctx.lineTo(cx + 48, emblemY)
      ctx.moveTo(cx, emblemY - 48); ctx.lineTo(cx, emblemY - 24)
      ctx.moveTo(cx, emblemY + 24); ctx.lineTo(cx, emblemY + 48)
      ctx.stroke()
      ctx.strokeStyle = hexToRgba(theme.primary, 0.35)
      ctx.strokeRect(cx - 56, emblemY - 40, 112, 80)
    } else if (recipe.id === 'botanical') {
      ctx.fillStyle = hexToRgba(theme.primary, 0.1)
      ctx.beginPath()
      ctx.arc(cx, emblemY, 44, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = hexToRgba(motifInk, 0.72)
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(cx, emblemY + 30)
      ctx.lineTo(cx, emblemY - 28)
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(cx, emblemY + 8)
      ctx.quadraticCurveTo(cx - 32, emblemY - 4, cx - 22, emblemY - 26)
      ctx.quadraticCurveTo(cx - 4, emblemY - 18, cx, emblemY + 8)
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(cx, emblemY - 2)
      ctx.quadraticCurveTo(cx + 32, emblemY - 14, cx + 22, emblemY - 34)
      ctx.quadraticCurveTo(cx + 4, emblemY - 24, cx, emblemY - 2)
      ctx.stroke()
    } else if (recipe.id === 'pixel') {
      ctx.fillStyle = theme.primary
      const u = 10
      for (const [dx, dy] of [
        [-1, -2], [0, -2], [1, -2], [-2, -1], [-1, -1], [0, -1], [1, -1], [2, -1],
        [-2, 0], [-1, 0], [0, 0], [1, 0], [2, 0], [-1, 1], [0, 1], [1, 1], [0, 2],
      ]) {
        ctx.fillRect(cx + dx * u - u / 2, emblemY + dy * u - u / 2, u - 1, u - 1)
      }
    } else if (recipe.id === 'dopamine') {
      ctx.strokeStyle = hexToRgba(theme.primary, 0.45)
      ctx.lineWidth = 2.5
      ctx.beginPath()
      ctx.moveTo(cx - 84, emblemY); ctx.lineTo(cx - 46, emblemY)
      ctx.moveTo(cx + 46, emblemY); ctx.lineTo(cx + 84, emblemY)
      ctx.stroke()
      ctx.fillStyle = theme.secondary
      ctx.beginPath()
      ctx.arc(cx + 5, emblemY + 5, 32, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = theme.surface
      ctx.strokeStyle = theme.textColor
      ctx.lineWidth = 3
      ctx.beginPath()
      ctx.arc(cx, emblemY, 32, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = theme.primary
      ctx.font = `900 40px ${FONT_STACKS.sans}`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText('✳', cx, emblemY + 2)
    } else if (recipe.id === 'illustrated') {
      ctx.fillStyle = theme.primary
      ctx.font = `800 52px ${FONT_STACKS.sans}`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText('✿', cx, emblemY)
    } else {
      ctx.strokeStyle = hexToRgba(motifInk, 0.45)
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.moveTo(cx - 80, emblemY)
      ctx.lineTo(cx - 18, emblemY)
      ctx.moveTo(cx + 18, emblemY)
      ctx.lineTo(cx + 80, emblemY)
      ctx.stroke()
      ctx.fillStyle = motifInk
      ctx.beginPath()
      ctx.arc(cx, emblemY, 6, 0, Math.PI * 2)
      ctx.fill()
    }

    const caption = fallbackText.trim()
    if (caption) {
      ctx.font = `600 28px ${headingFamily}`
      ctx.fillStyle = pickReadableColor(theme.background, [theme.textColor, theme.secondary])
      ctx.textAlign = 'center'
      ctx.textBaseline = 'top'
      const lines = truncateText(t => ctx.measureText(t).width, caption, 2, artRect.width - 96)
      lines.forEach((line, index) => {
        ctx.fillText(line, cx, artRect.y + artRect.height * 0.56 + index * 38)
      })
    }
    ctx.restore()
  }

  // Hero frame border strokes
  if (recipe.heroBorder === 'double-brass') {
    traceHeroPath(ctx, plate, recipe, plateRadius)
    ctx.strokeStyle = theme.border
    ctx.lineWidth = 2
    ctx.stroke()
    traceHeroPath(ctx, artRect, recipe, Math.max(0, plateRadius - 6))
    ctx.strokeStyle = hexToRgba(theme.secondary, 0.55)
    ctx.lineWidth = 1.5
    ctx.stroke()
  } else if (recipe.heroBorder === 'hairline' || recipe.heroBorder === 'soft-leaf') {
    traceHeroPath(ctx, artRect, recipe, plateRadius)
    ctx.strokeStyle = recipe.heroBorder === 'soft-leaf' ? hexToRgba(theme.primary, 0.45) : theme.border
    ctx.lineWidth = 1.5
    ctx.stroke()
  } else if (recipe.heroBorder === 'sticker-mat') {
    traceHeroPath(ctx, plate, recipe, 26)
    ctx.strokeStyle = theme.textColor
    ctx.lineWidth = 3
    ctx.stroke()
  } else if (recipe.heroBorder === 'pixel-double') {
    ctx.strokeStyle = theme.textColor
    ctx.lineWidth = 4
    ctx.strokeRect(plate.x, plate.y, plate.width, plate.height)
    ctx.lineWidth = 2
    ctx.strokeRect(artRect.x, artRect.y, artRect.width, artRect.height)
  } else if (recipe.heroBorder === 'gold-halo') {
    traceHeroPath(ctx, artRect, recipe, 6)
    ctx.strokeStyle = theme.primary
    ctx.lineWidth = 2.5
    ctx.stroke()
    const halo = { x: artRect.x - 8, y: artRect.y - 8, width: artRect.width + 16, height: artRect.height + 16 }
    traceHeroPath(ctx, halo, recipe, 10)
    ctx.strokeStyle = hexToRgba(theme.secondary, 0.35)
    ctx.lineWidth = 1
    ctx.stroke()
  } else if (recipe.heroBorder === 'bold-offset') {
    ctx.strokeStyle = theme.textColor
    ctx.lineWidth = 4
    ctx.strokeRect(plate.x, plate.y, plate.width, plate.height)
  } else if (recipe.heroBorder === 'hud-brackets') {
    traceHeroPath(ctx, artRect, recipe, 0)
    ctx.strokeStyle = hexToRgba(theme.primary, 0.72)
    ctx.lineWidth = 2
    ctx.stroke()
    const len = 26
    ctx.strokeStyle = theme.secondary
    ctx.lineWidth = 3
    for (const [bx, by, dx, dy] of [
      [artRect.x - 6, artRect.y - 6, 1, 1],
      [artRect.x + artRect.width + 6, artRect.y - 6, -1, 1],
      [artRect.x - 6, artRect.y + artRect.height + 6, 1, -1],
      [artRect.x + artRect.width + 6, artRect.y + artRect.height + 6, -1, -1],
    ]) {
      ctx.beginPath()
      ctx.moveTo(bx + dx * len, by)
      ctx.lineTo(bx, by)
      ctx.lineTo(bx, by + dy * len)
      ctx.stroke()
    }
  }

  ctx.restore()
}

function drawMetricsBars(
  ctx: CanvasRenderingContext2D,
  metrics: PosterMetric[],
  theme: Product['theme'],
  recipe: ShareStyleRecipe,
  x: number,
  width: number,
  startY: number,
  bodyFamily: string,
) {
  const dividerInk = hexToRgba(theme.border, 0.75)
  ctx.strokeStyle = dividerInk
  ctx.lineWidth = recipe.id === 'dopamine' ? 3 : 1.5
  ctx.beginPath()
  ctx.moveTo(x, startY - 12)
  ctx.lineTo(x + width, startY - 12)
  ctx.stroke()

  const rowH = 50
  const labelInk = pickReadableColor(theme.surface, [theme.textColor])
  const valInk = pickReadableColor(theme.surface, [theme.secondary, theme.textColor])
  const labelW = 228
  const valueSpace = 92
  const barX = x + labelW + 16
  const barW = width - labelW - 16 - valueSpace

  metrics.slice(0, 4).forEach((item, index) => {
    const rowY = startY + index * rowH
    const cy = rowY + 24
    const pct = Math.max(0, Math.min(100, item.value ?? 0))

    ctx.font = `600 24px ${bodyFamily}`
    ctx.fillStyle = labelInk
    ctx.textBaseline = 'middle'
    ctx.textAlign = 'start'
    const labelText = truncateText(t => ctx.measureText(t).width, item.label, 1, labelW)[0] ?? ''
    ctx.fillText(labelText, x, cy)

    if (recipe.metricStyle === 'pixel-blocks' || recipe.metricStyle === 'scan-segments') {
      const blocks = 14
      const gap = 5
      const blockW = (barW - gap * (blocks - 1)) / blocks
      const blockH = 14
      const lit = Math.round((pct / 100) * blocks)
      for (let b = 0; b < blocks; b++) {
        ctx.fillStyle = b < lit
          ? (recipe.metricStyle === 'scan-segments' && b >= lit - 2 ? theme.secondary : theme.primary)
          : hexToRgba(theme.border, 0.28)
        ctx.fillRect(barX + b * (blockW + gap), cy - blockH / 2, blockW, blockH)
      }
    } else if (recipe.metricStyle === 'bold-pop') {
      const barH = 16
      ctx.fillStyle = hexToRgba(theme.border, 0.14)
      ctx.fillRect(barX, cy - barH / 2, barW, barH)
      ctx.fillStyle = index % 2 === 0 ? theme.primary : theme.secondary
      const fillW = Math.max(10, Math.round((barW * pct) / 100))
      ctx.fillRect(barX, cy - barH / 2, fillW, barH)
      ctx.strokeStyle = theme.textColor
      ctx.lineWidth = 2
      ctx.strokeRect(barX, cy - barH / 2, barW, barH)
    } else {
      const thin = recipe.metricStyle === 'hairline-editorial' || recipe.metricStyle === 'linen-thin' || recipe.metricStyle === 'swiss-minimal'
      const barH = thin ? 6 : recipe.metricStyle === 'candy-rounded' || recipe.metricStyle === 'leaf-track' ? 13 : 9
      const barR = recipe.metricStyle === 'swiss-minimal' ? 0 : barH / 2
      ctx.fillStyle = hexToRgba(theme.border, 0.34)
      ctx.beginPath()
      ctx.roundRect(barX, cy - barH / 2, barW, barH, barR)
      ctx.fill()

      const fillW = Math.max(barH, Math.round((barW * pct) / 100))
      ctx.fillStyle = recipe.metricStyle === 'gold-filament' ? theme.primary : theme.primary
      ctx.beginPath()
      ctx.roundRect(barX, cy - barH / 2, fillW, barH, barR)
      ctx.fill()

      if (recipe.metricStyle === 'gold-filament' || recipe.metricStyle === 'fine-brass') {
        ctx.fillStyle = theme.secondary
        ctx.beginPath()
        ctx.arc(barX + fillW, cy, 5, 0, Math.PI * 2)
        ctx.fill()
      }
    }

    ctx.font = `700 24px ${FONT_STACKS.mono}`
    ctx.fillStyle = valInk
    ctx.textAlign = 'end'
    const valStr = item.text ?? `${Math.round(pct)}%`
    ctx.fillText(valStr, x + width, cy)
    ctx.textAlign = 'start'
  })
}

function drawMetricsCards(
  ctx: CanvasRenderingContext2D,
  metrics: PosterMetric[],
  theme: Product['theme'],
  recipe: ShareStyleRecipe,
  x: number,
  width: number,
  startY: number,
  bodyFamily: string,
  headingFamily: string,
) {
  const items = metrics.slice(0, 4)
  const cols = items.length === 1 ? 1 : 2
  const gapX = 16
  const gapY = 14
  const cellW = cols === 1 ? width : Math.floor((width - gapX) / 2)
  const cellH = items.length === 1 ? 72 : items.length === 2 ? 84 : 80
  const labelInk = pickReadableColor(theme.surface, [theme.secondary, theme.textColor])
  const valInk = pickReadableColor(theme.surface, [theme.textColor])
  const borderInk = recipe.id === 'dopamine' || recipe.id === 'pixel' || recipe.id === 'illustrated'
    ? theme.textColor
    : theme.border
  const radius = recipe.outerCorner === 'square' || recipe.outerCorner === 'chamfer' ? 0 : Math.min(16, Math.max(4, recipe.outerRadius / 2))

  items.forEach((item, index) => {
    const col = index % cols
    const row = Math.floor(index / cols)
    const cx = x + col * (cellW + gapX)
    const cy = startY + row * (cellH + gapY)

    ctx.save()
    ctx.fillStyle = mixHex(theme.surface, theme.background, 0.25)
    ctx.beginPath()
    if (radius > 0) ctx.roundRect(cx, cy, cellW, cellH, radius)
    else ctx.rect(cx, cy, cellW, cellH)
    ctx.fill()

    if (recipe.id === 'editorial' || recipe.id === 'kinfolk' || recipe.id === 'botanical' || recipe.id === 'modern') {
      ctx.strokeStyle = borderInk
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.moveTo(cx, cy + cellH)
      ctx.lineTo(cx + cellW, cy + cellH)
      ctx.stroke()
    } else {
      ctx.strokeStyle = borderInk
      ctx.lineWidth = recipe.id === 'dopamine' || recipe.id === 'pixel' ? 2.5 : 1.5
      ctx.stroke()
    }

    const val = item.text ?? (item.value !== undefined ? `${Math.round(item.value)}%` : '—')
    if (items.length === 1) {
      ctx.textBaseline = 'middle'
      ctx.textAlign = 'start'
      ctx.font = `600 22px ${bodyFamily}`
      ctx.fillStyle = labelInk
      const label = truncateText(t => ctx.measureText(t).width, item.label, 1, Math.floor(cellW * 0.55))[0] ?? ''
      ctx.fillText(label, cx + 22, cy + cellH / 2)

      ctx.textAlign = 'end'
      ctx.font = `700 32px ${recipe.headingMode === 'mono' ? FONT_STACKS.mono : headingFamily}`
      ctx.fillStyle = valInk
      const valLine = truncateText(t => ctx.measureText(t).width, val, 1, Math.floor(cellW * 0.38))[0] ?? val
      ctx.fillText(valLine, cx + cellW - 22, cy + cellH / 2)
    } else {
      ctx.textBaseline = 'top'
      ctx.textAlign = 'start'
      ctx.font = `600 20px ${bodyFamily}`
      ctx.fillStyle = labelInk
      const label = truncateText(t => ctx.measureText(t).width, item.label, 1, cellW - 28)[0] ?? ''
      ctx.fillText(label, cx + 14, cy + 12)

      ctx.font = `700 28px ${recipe.headingMode === 'mono' ? FONT_STACKS.mono : headingFamily}`
      ctx.fillStyle = valInk
      const valLine = truncateText(t => ctx.measureText(t).width, val, 1, cellW - 28)[0] ?? val
      ctx.fillText(valLine, cx + 14, cy + 40)
    }
    ctx.restore()
  })
}

export function drawInfoSection(
  ctx: CanvasRenderingContext2D,
  theme: Product['theme'],
  recipe: ShareStyleRecipe,
  layout: PosterLayout,
  metrics: PosterMetric[],
  keywords: string[],
  headingFamily: string,
  bodyFamily: string,
) {
  const { header, titleSize, titleLines, titleY, subtitleLines, subtitleY, summaryLines, summaryY, metricsY, keywordsY } = layout
  const x = header.x
  const width = header.width
  const centered = recipe.titleAlign === 'center'
  const textX = centered ? x + width / 2 : x
  const titleInk = pickReadableColor(theme.surface, [theme.textColor])
  const subInk = pickReadableColor(theme.surface, [theme.secondary, theme.textColor])
  const bodyInk = mixHex(titleInk, theme.surface, 0.16)

  ctx.save()
  ctx.textBaseline = 'top'
  ctx.textAlign = centered ? 'center' : 'start'

  // Result headline
  ctx.font = `${recipe.titleWeight} ${titleSize}px ${headingFamily}`
  ctx.fillStyle = titleInk
  const titleLineH = Math.round(titleSize * 1.24)
  titleLines.forEach((line, idx) => {
    ctx.fillText(line, textX, titleY + idx * titleLineH)
    if (recipe.id === 'cyber' && idx === titleLines.length - 1) {
      const lineW = ctx.measureText(line).width
      if (lineW + 24 <= width) {
        ctx.fillStyle = theme.primary
        ctx.fillText('_', textX + lineW + 2, titleY + idx * titleLineH)
        ctx.fillStyle = titleInk
      }
    }
  })

  // Subtitle
  if (subtitleLines.length) {
    ctx.font = `500 31px ${bodyFamily}`
    ctx.fillStyle = subInk
    const subLineH = Math.round(31 * 1.38)
    subtitleLines.forEach((line, idx) => ctx.fillText(line, textX, subtitleY + idx * subLineH))
  }

  // Summary excerpt
  if (summaryLines.length) {
    ctx.font = `400 25px ${bodyFamily}`
    ctx.fillStyle = bodyInk
    const sumLineH = Math.round(25 * 1.44)
    summaryLines.forEach((line, idx) => ctx.fillText(line, textX, summaryY + idx * sumLineH))
  }
  ctx.restore()

  // Metrics
  if (metrics.length > 0) {
    if (layout.metricsMode === 'bars') {
      drawMetricsBars(ctx, metrics, theme, recipe, x, width, metricsY, bodyFamily)
    } else {
      drawMetricsCards(ctx, metrics, theme, recipe, x, width, metricsY, bodyFamily, headingFamily)
    }
  }

  // Keywords
  const cleanWords = keywords.map(k => k.trim()).filter(Boolean).slice(0, 5)
  if (cleanWords.length > 0) {
    ctx.save()
    ctx.font = `600 22px ${recipe.headingMode === 'mono' ? FONT_STACKS.mono : bodyFamily}`
    ctx.textBaseline = 'middle'
    const chipH = 40
    const gap = 12
    const chips = cleanWords.map(word => {
      const text = recipe.chipStyle === 'cyber-chip' ? `#${word}` : word
      const w = Math.min(width, Math.round(ctx.measureText(text).width + 34))
      return { text, w }
    })

    const visible: { text: string; w: number }[] = []
    let totalW = 0
    for (const chip of chips) {
      const added = visible.length ? chip.w + gap : chip.w
      if (totalW + added > width) break
      visible.push(chip)
      totalW += added
    }

    let cx = centered ? x + Math.round((width - totalW) / 2) : x
    const chipRadius = recipe.chipStyle === 'pixel-chip' || recipe.chipStyle === 'square-outline' || recipe.chipStyle === 'cyber-chip'
      ? 0
      : recipe.chipStyle === 'pop-chip' || recipe.chipStyle === 'dossier' || recipe.chipStyle === 'editorial-outline'
        ? 4
        : 20
    const chipBorder = recipe.chipStyle === 'pop-chip' || recipe.chipStyle === 'pixel-chip' || recipe.chipStyle === 'pill'
      ? theme.textColor
      : theme.border
    const chipTextInk = pickReadableColor(theme.surface, [theme.textColor])

    for (const chip of visible) {
      if (recipe.chipStyle === 'pop-chip') {
        ctx.fillStyle = theme.textColor
        ctx.beginPath()
        ctx.roundRect(cx + 3, keywordsY + 3, chip.w, chipH, chipRadius)
        ctx.fill()
      }
      ctx.fillStyle = recipe.chipStyle === 'pop-chip'
        ? mixHex(theme.surface, theme.secondary, 0.14)
        : hexToRgba(theme.secondary, 0.11)
      ctx.strokeStyle = chipBorder
      ctx.lineWidth = recipe.chipStyle === 'pop-chip' || recipe.chipStyle === 'pixel-chip' ? 2 : 1.5
      ctx.beginPath()
      if (chipRadius > 0) ctx.roundRect(cx, keywordsY, chip.w, chipH, chipRadius)
      else ctx.rect(cx, keywordsY, chip.w, chipH)
      ctx.fill()
      ctx.stroke()

      ctx.fillStyle = chipTextInk
      ctx.textAlign = 'center'
      ctx.fillText(chip.text, cx + chip.w / 2, keywordsY + chipH / 2, chip.w - 16)
      cx += chip.w + gap
    }
    ctx.restore()
  }
}

export function drawFooter(
  ctx: CanvasRenderingContext2D,
  footerText: string,
  theme: Product['theme'],
  recipe: ShareStyleRecipe,
  layout: PosterLayout,
  bodyFamily: string,
) {
  const { header, footerRuleY, footerTextY } = layout
  const x = header.x
  const width = header.width
  const centered = recipe.footerStyle === 'centered-star'
  const ruleInk = recipe.footerStyle === 'bold-rule' ? theme.textColor : hexToRgba(theme.border, 0.72)

  ctx.save()
  ctx.strokeStyle = ruleInk
  ctx.lineWidth = recipe.footerStyle === 'bold-rule' ? 3 : 1.25
  if (recipe.footerStyle === 'dotted') ctx.setLineDash([4, 6])
  ctx.beginPath()
  ctx.moveTo(x, footerRuleY)
  ctx.lineTo(x + width, footerRuleY)
  ctx.stroke()

  if (recipe.footerStyle === 'double-rule') {
    ctx.setLineDash([])
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(x, footerRuleY + 5)
    ctx.lineTo(x + width, footerRuleY + 5)
    ctx.stroke()
  }
  ctx.restore()

  if (!footerText.trim()) return

  const display = recipe.footerStyle === 'centered-star'
    ? `✦ ${footerText} ✦`
    : recipe.footerStyle === 'terminal-log'
      ? `// ${footerText}`
      : footerText

  ctx.save()
  ctx.font = `500 24px ${recipe.headingMode === 'mono' ? FONT_STACKS.mono : bodyFamily}`
  ctx.fillStyle = pickReadableColor(theme.surface, [theme.secondary, theme.textColor])
  ctx.textBaseline = 'top'
  ctx.textAlign = centered ? 'center' : 'start'
  const hasCornerFooterMotif = ['flower', 'starburst', 'leaf'].includes(recipe.cornerAccent)
  const footerMaxWidth = hasCornerFooterMotif && !centered ? width - 72 : width
  const lines = truncateText(t => ctx.measureText(t).width, display, 1, footerMaxWidth)
  if (lines[0]) ctx.fillText(lines[0], centered ? x + width / 2 : x, footerTextY)
  ctx.restore()
}
