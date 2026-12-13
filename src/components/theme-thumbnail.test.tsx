import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { themes } from '../data/themes'
import { createAnyProject } from '../core/project'
import { ThemeThumbnail } from './theme-thumbnail'

describe('主题缩略预览', () => {
  it('使用真实离线播放器 iframe 并从辅助技术和 Tab 顺序中隐藏', () => {
    const html = renderToStaticMarkup(createElement(ThemeThumbnail, {
      product: createAnyProject('quiz', themes[0]),
      theme: themes[0],
    }))
    const frame = html.match(/<iframe\b[^>]*>/)?.[0] ?? ''
    expect(html).toContain('aria-hidden="true"')
    expect(frame).toMatch(/srcdoc=/i)
    expect(frame).toContain('title=""')
    expect(frame).toContain('tabindex="-1"')
    expect(frame).toContain('loading="lazy"')
    expect(frame).toContain('sandbox="allow-scripts allow-forms"')
  })
})
