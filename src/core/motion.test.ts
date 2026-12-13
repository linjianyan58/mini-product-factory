import { afterEach, describe, expect, it, vi } from 'vitest'
import { animateNumber, computeStatDeltas, formatAnimatedNumber, motionActive } from './runtime/motion'

afterEach(() => {
  vi.unstubAllGlobals()
})

function stubMotionEnv(motion: string, reduced = false, visualStyle = 'archive') {
  vi.stubGlobal('document', { body: { dataset: { motion, visualStyle } } })
  vi.stubGlobal('window', {
    matchMedia: (query: string) => ({ matches: query.includes('prefers-reduced-motion') ? reduced : false }),
  })
  vi.stubGlobal('getComputedStyle', () => ({ color: 'rgb(168, 62, 43)' }))
}

function fakeElement(initialText: string) {
  const classes = new Set<string>()
  const styles = new Map<string, string>()
  return {
    isConnected: true,
    textContent: initialText,
    dataset: {} as Record<string, string>,
    classList: {
      add: (name: string) => { classes.add(name) },
      remove: (name: string) => { classes.delete(name) },
      has: (name: string) => classes.has(name),
    },
    style: {
      setProperty: (k: string, v: string) => { styles.set(k, v) },
      removeProperty: (k: string) => { styles.delete(k) },
      get: (k: string) => styles.get(k),
    },
  }
}

describe('动效与交互辅助函数', () => {
  it('formatAnimatedNumber 规范小数位、消除负零并附加后缀', () => {
    expect(formatAnimatedNumber(82.44, 1)).toBe('82.4')
    expect(formatAnimatedNumber(-0.001, 1, '%')).toBe('0.0%')
    expect(formatAnimatedNumber(1950, 0, ' 元')).toBe('1950 元')
  })

  it('computeStatDeltas 只返回发生变化的状态差值', () => {
    expect(computeStatDeltas(undefined, { courage: 10 })).toEqual({})
    expect(computeStatDeltas({ time: 0, vitality: 80, mood: 5 }, { time: 1, vitality: 70, mood: 5 })).toEqual({
      time: 1,
      vitality: -10,
    })
  })

  it('animateNumber 保持真实 textContent 不变并在结束后清理叠层属性', () => {
    stubMotionEnv('gentle', false)
    const callbacks: ((now: number) => void)[] = []
    vi.stubGlobal('performance', { now: () => 0 })
    vi.stubGlobal('requestAnimationFrame', (cb: (now: number) => void) => {
      callbacks.push(cb)
      return callbacks.length
    })

    const element = fakeElement('82.4')
    animateNumber(element as unknown as HTMLElement, 82.4, { digits: 1, duration: 500, delay: 50 })

    expect(element.textContent).toBe('82.4')
    expect(element.classList.has('count-up')).toBe(true)
    expect(element.dataset.countDisplay).toBe('0.0')

    callbacks.shift()?.(30)
    expect(element.dataset.countDisplay).toBe('0.0')

    callbacks.shift()?.(300)
    expect(Number(element.dataset.countDisplay)).toBeGreaterThan(50)
    expect(Number(element.dataset.countDisplay)).toBeLessThan(82.4)
    expect(element.textContent).toBe('82.4')

    callbacks.shift()?.(600)
    expect(element.classList.has('count-up')).toBe(false)
    expect(element.dataset.countDisplay).toBeUndefined()
    expect(element.textContent).toBe('82.4')
  })

  it('pixel 风格下 animateNumber 按 1/8 步进跳变并保持 textContent 与收尾清理', () => {
    stubMotionEnv('gentle', false, 'pixel')
    const callbacks: ((now: number) => void)[] = []
    vi.stubGlobal('performance', { now: () => 0 })
    vi.stubGlobal('requestAnimationFrame', (cb: (now: number) => void) => {
      callbacks.push(cb)
      return callbacks.length
    })

    const element = fakeElement('80%')
    animateNumber(element as unknown as HTMLElement, 80, { digits: 0, suffix: '%', duration: 400, delay: 0 })

    expect(element.textContent).toBe('80%')
    expect(element.dataset.countDisplay).toBe('0%')

    callbacks.shift()?.(50)
    expect(element.dataset.countDisplay).toBe('10%')

    callbacks.shift()?.(80)
    expect(element.dataset.countDisplay).toBe('10%')

    callbacks.shift()?.(250)
    expect(element.dataset.countDisplay).toBe('50%')
    expect(element.textContent).toBe('80%')

    callbacks.shift()?.(400)
    expect(element.classList.has('count-up')).toBe(false)
    expect(element.dataset.countDisplay).toBeUndefined()
    expect(element.textContent).toBe('80%')
  })

  it('关闭主题动效或系统开启减弱动态效果时跳过数值动画', () => {
    stubMotionEnv('none', false)
    expect(motionActive()).toBe(false)
    const elA = fakeElement('100')
    animateNumber(elA as unknown as HTMLElement, 100)
    expect(elA.classList.has('count-up')).toBe(false)
    expect(elA.dataset.countDisplay).toBeUndefined()

    stubMotionEnv('immersive', true)
    expect(motionActive()).toBe(false)
    const elB = fakeElement('100')
    animateNumber(elB as unknown as HTMLElement, 100)
    expect(elB.classList.has('count-up')).toBe(false)
  })
})
