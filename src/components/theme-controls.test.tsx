import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ThemeControls } from './product-fields'
import { defaultTheme } from '../data/themes'

describe('主题控制分组', () => {
  it('把排版与纹理动效分组且各控制项只出现一次', () => {
    const markup = renderToStaticMarkup(createElement(ThemeControls, {
      theme: defaultTheme,
      change: () => {},
    }))
    expect(markup).toContain('排版与组件')
    expect(markup).toContain('纹理与动效')
    expect(markup).not.toContain('设计令牌')
    expect(markup).toContain('页面背景 · 横版')
    expect(markup).toContain('页面背景 · 移动竖版')
    expect(markup).toContain('id="theme-background"')
    expect(markup).toContain('id="theme-mobile-background"')
    for (const label of ['背景纹理', '阴影', '页面动效']) {
      expect(markup.match(new RegExp(`<span>${label}</span>`, 'g'))).toHaveLength(1)
    }
  })
})
