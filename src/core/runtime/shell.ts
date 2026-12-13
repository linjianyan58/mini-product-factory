import type { RuntimeProduct } from '../engines/registry'
import { visualStyleFor } from '../visual-styles'
import { backgroundForViewport, imageSource } from './background'
import { animateNumber, computeStatDeltas, motionActive, staggerElement } from './motion'
import { initLiveOps, mountAnnouncement, reportComplete } from './live'

export { animateNumber, backgroundForViewport, computeStatDeltas, imageSource, initLiveOps, motionActive, mountAnnouncement, reportComplete, staggerElement }

let detachBackgroundListener: (() => void) | undefined

export function readProduct<C>() {
  return JSON.parse(document.querySelector('#product-config')!.textContent!) as RuntimeProduct<C> & {
    live?: { productId?: string; origin?: string }
  }
}
export function themeRuntime({ info, theme }: RuntimeProduct<unknown>) {
  document.title = info.name.trim() || '数字产品'
  const tokens = theme.tokens
  const fonts = {
    serif: '"Songti SC", "Noto Serif CJK SC", "Source Han Serif SC", SimSun, serif',
    sans: 'system-ui, "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif',
    mono: 'ui-monospace, Consolas, "PingFang SC", "Microsoft YaHei", monospace',
  }
  const [red, green, blue] = theme.background.slice(1).match(/../g)!.map(channel => {
    const value = Number.parseInt(channel, 16) / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  document.documentElement.style.colorScheme = red * 0.2126 + green * 0.7152 + blue * 0.0722 < 0.179 ? 'dark' : 'light'
  let themeColor = document.head.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
  if (!themeColor) {
    themeColor = document.createElement('meta')
    themeColor.name = 'theme-color'
    document.head.append(themeColor)
  }
  themeColor.content = theme.background
  const variables = {
    primary: theme.primary, secondary: theme.secondary, background: theme.background, text: theme.textColor,
    surface: theme.surface, 'button-text': theme.buttonText, border: theme.border, radius: `${theme.radius}px`,
    size: `${theme.fontSize}px`, font: fonts[theme.font],
    muted: tokens.muted ?? theme.secondary, accent: tokens.accent ?? theme.primary,
    success: tokens.success, warning: tokens.warning, error: tokens.error,
    'heading-font': tokens.headingFont === 'inherit' ? fonts[theme.font] : fonts[tokens.headingFont],
    'heading-weight': String(tokens.headingWeight), 'body-weight': String(tokens.bodyWeight), 'line-height': String(tokens.lineHeight),
    'page-width': `${tokens.pageWidth}px`, spacing: `${tokens.pageSpacing}px`, padding: `${tokens.contentPadding}px`,
    gap: `${tokens.cardGap}px`, 'image-radius': `${tokens.imageRadius}px`,
  }
  for (const [key, value] of Object.entries(variables)) document.documentElement.style.setProperty('--' + key, value)
  for (const key of ['card','button'] as const) document.body.dataset[key] = theme[key]
  document.body.dataset.result = theme.resultCard
  document.body.dataset.cover = theme.coverLayout
  for (const key of ['inputStyle','tabStyle','progressStyle','modalStyle','presentation','texture','shadow','motion'] as const) document.body.dataset[key] = tokens[key]
  document.body.dataset.visualStyle = visualStyleFor(theme)

  detachBackgroundListener?.()
  detachBackgroundListener = undefined

  const applyBackground = (isPortrait: boolean) => {
    const active = backgroundForViewport(theme, isPortrait)
    if (active) {
      document.body.style.setProperty('--background-image', `url("${active}")`)
      document.body.dataset.hasBackground = 'true'
      document.body.dataset.backgroundOrientation = isPortrait ? 'portrait' : 'landscape'
    } else {
      document.body.style.removeProperty('--background-image')
      if (!document.body.getAttribute('style')?.trim()) document.body.removeAttribute('style')
      delete document.body.dataset.hasBackground
      delete document.body.dataset.backgroundOrientation
    }
  }

  const media = typeof window.matchMedia === 'function' ? window.matchMedia('(orientation: portrait)') : undefined
  applyBackground(Boolean(media?.matches))

  if (media && (imageSource(theme.backgroundImage) || imageSource(theme.mobileBackgroundImage || ''))) {
    const onChange = (event: MediaQueryListEvent) => applyBackground(event.matches)
    if (typeof media.addEventListener === 'function') {
      media.addEventListener('change', onChange)
      detachBackgroundListener = () => media.removeEventListener('change', onChange)
    } else if (typeof media.addListener === 'function') {
      media.addListener(onChange)
      detachBackgroundListener = () => media.removeListener(onChange)
    }
  }
}

export function node<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = '') {
  const element = document.createElement(tag)
  element.className = className
  element.textContent = text
  return element
}
export function text(parent: HTMLElement, tag: 'p' | 'h1' | 'h2' | 'span', value: string, className = '') {
  if (value.trim()) parent.append(node(tag, className, value))
}
export function button(label: string, action: () => void, className = 'primary') {
  const control = node('button', className, label)
  control.type = 'button'
  control.addEventListener('click', action)
  return control
}
export function image(parent: HTMLElement, value: string, className = '') {
  const source = imageSource(value)
  if (!source) return
  const element = node('img', className)
  element.src = source
  element.alt = ''
  element.decoding = 'async'
  if (className.split(' ').includes('cover')) element.fetchPriority = 'high'
  element.addEventListener('error', () => element.remove())
  parent.append(element)
  return element
}

export function cover(parent: HTMLElement, source: string) {
  const frame = node('div', 'cover-frame')
  const art = image(frame, source, 'cover')
  if (!art) return
  art.addEventListener('error', () => frame.remove())
  parent.append(frame)
}
export function previewCommands(handlers: Record<string, () => void>) {
  if (window.parent === window) return
  window.addEventListener('message', event => {
    if (event.source === window.parent && typeof event.data === 'string' && Object.hasOwn(handlers, event.data)) handlers[event.data]()
  })
}
export function screen(className: string) {
  const root = document.querySelector<HTMLElement>('#app')!
  const article = node('article', `screen ${className}`)
  root.replaceChildren(article)
  return article
}

export function focusHeading(heading: HTMLElement) {
  heading.tabIndex = -1
  heading.focus({ preventScroll: true })
  heading.scrollIntoView({ block: 'nearest' })
}

export function finishScreen(article: HTMLElement, moveFocus = true) {
  window.scrollTo(0, 0)
  const heading = article.querySelector('h1')
  if (moveFocus && heading) focusHeading(heading)
}

export function saveImageButton(label: string, save: () => Promise<void>, status: HTMLElement, className = 'primary') {
  status.setAttribute('role', 'status')
  const control = button(label, async () => {
    if (control.getAttribute('aria-disabled') === 'true') return
    control.setAttribute('aria-disabled', 'true')
    status.textContent = '正在生成图片…'
    try {
      await save()
      status.textContent = '图片已生成，下载已开始。'
    } catch {
      status.textContent = '图片未能保存，请重试。'
    } finally {
      control.removeAttribute('aria-disabled')
    }
  }, `${className} save-cta`)
  return control
}
