import { describe, expect, it } from 'vitest'
import { defaultTheme, themes } from '../data/themes'
import { themeSchema } from './schema'
import { createAnyProject, parseProject } from './project'
import { engineIds } from './engines/registry'
import { availableThemes, libraryDefault } from '../services/themes'

describe('独立主题', () => {
  it('旧主题补齐令牌并保留既有视觉字段，缺失移动背景图时默认为空串', () => {
    const { tokens, mobileBackgroundImage, ...legacy } = defaultTheme
    expect(mobileBackgroundImage).toBe('')
    expect(themeSchema.parse(legacy)).toEqual(defaultTheme)
    expect(themes).toHaveLength(12)

    const withDualBg = {
      ...defaultTheme,
      backgroundImage: 'data:image/png;base64,AAAA',
      mobileBackgroundImage: 'data:image/png;base64,BBBB',
    }
    expect(themeSchema.parse(JSON.parse(JSON.stringify(withDualBg)))).toEqual(withDualBg)
  })
  it('同一主题快照可用于每种引擎且不受模板引用修改', () => {
    const shared = themes.find(theme => theme.id === 'pixel')!
    for (const id of engineIds) {
      const project = createAnyProject(id, shared)
      expect(parseProject(project).theme.tokens.texture).toBe('tiles')
      project.theme.tokens.texture = 'none'
      expect(shared.tokens.texture).toBe('tiles')
    }
  })
  it('优先使用自定义默认主题，删除后回退到系统主题', () => {
    const custom = { ...defaultTheme, id: 'custom' }
    expect(availableThemes({ defaultId: custom.id, custom: [custom] })).toContain(custom)
    expect(libraryDefault({ defaultId: custom.id, custom: [custom] })).toEqual(custom)
    expect(libraryDefault({ defaultId: custom.id, custom: [] })).toEqual(defaultTheme)
  })
})
