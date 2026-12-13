export function motionActive(): boolean {
  if (typeof document === 'undefined') return false
  if (document.body?.dataset.motion === 'none') return false
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false
  }
  return true
}

export function formatAnimatedNumber(value: number, digits = 0, suffix = ''): string {
  const safeDigits = Math.max(0, Math.min(6, Math.trunc(digits)))
  const threshold = 0.5 * 10 ** -safeDigits
  const normalized = Math.abs(value) < threshold ? 0 : value
  return normalized.toFixed(safeDigits) + suffix
}

export function computeStatDeltas(
  prev: Record<string, number> | undefined,
  next: Record<string, number>,
): Record<string, number> {
  if (!prev) return {}
  const deltas: Record<string, number> = {}
  for (const [id, value] of Object.entries(next)) {
    const oldValue = prev[id]
    if (Number.isFinite(oldValue) && Number.isFinite(value) && value !== oldValue) {
      deltas[id] = value - oldValue
    }
  }
  return deltas
}

export function staggerElement(element: HTMLElement, index: number) {
  element.style.setProperty('--stagger-index', String(Math.max(0, index)))
}

export function animateNumber(
  element: HTMLElement,
  target: number,
  options?: { digits?: number; suffix?: string; duration?: number; delay?: number },
) {
  if (!motionActive() || !Number.isFinite(target) || typeof requestAnimationFrame !== 'function') return
  const digits = options?.digits ?? 0
  const suffix = options?.suffix ?? ''
  const duration = Math.max(80, options?.duration ?? 500)
  const delay = Math.max(0, options?.delay ?? 60)

  const color = typeof getComputedStyle === 'function' ? getComputedStyle(element).color : ''
  if (color) element.style.setProperty('--count-color', color)

  element.classList.add('count-up')
  element.dataset.countDisplay = formatAnimatedNumber(0, digits, suffix)

  const start = typeof performance !== 'undefined' ? performance.now() : Date.now()

  const finish = () => {
    delete element.dataset.countDisplay
    element.classList.remove('count-up')
    element.style.removeProperty('--count-color')
  }

  const tick = (now: number) => {
    if (!element.isConnected) {
      finish()
      return
    }
    const elapsed = now - start - delay
    if (elapsed < 0) {
      requestAnimationFrame(tick)
      return
    }
    const progress = Math.min(1, elapsed / duration)
    if (progress >= 1) {
      finish()
      return
    }
    const eased = document.body?.dataset.visualStyle === 'pixel'
      ? Math.floor(progress * 8) / 8
      : 1 - (1 - progress) ** 3
    element.dataset.countDisplay = formatAnimatedNumber(target * eased, digits, suffix)
    requestAnimationFrame(tick)
  }

  requestAnimationFrame(tick)
}
