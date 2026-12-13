import { describe, expect, it } from 'vitest'
import { themes } from '../data/themes'
import { themeSchema } from './schema'
import { visualStyleFor, visualStyleIds } from './visual-styles'

describe('视觉母版标识', () => {
  it('十二套内置主题各自绑定同名母版且没有遗漏', () => {
    expect(themes).toHaveLength(12)
    expect(new Set(themes.map(theme => theme.styleId))).toEqual(new Set(visualStyleIds))
    for (const theme of themes) expect(visualStyleFor(theme)).toBe(theme.id)
  })

  it('旧内置主题按 id 回退，复制主题保留母版', () => {
    expect(visualStyleFor({ id: 'archive' })).toBe('archive')
    expect(visualStyleFor({ id: 'copy-1', styleId: 'archive' })).toBe('archive')
  })

  it('旧自定义主题和导入主题不错误套用内置母版', () => {
    expect(visualStyleFor({ id: 'legacy-custom' })).toBe('custom')
    const imported = themeSchema.parse({ ...themes[0], id: 'external', styleId: undefined })
    expect(visualStyleFor(imported)).toBe('custom')
  })
})
