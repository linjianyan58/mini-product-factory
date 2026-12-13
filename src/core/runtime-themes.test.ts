import { describe, expect, it } from 'vitest'
import { buildProductHtml } from './export'
import { createAnyProject } from './project'
import { engineIds } from './engines/registry'
import { themes } from '../data/themes'

describe('视觉母版装配', () => {
  it('三种引擎都包含母版运行时', () => {
    for (const engineId of engineIds) {
      const project = createAnyProject(engineId, themes[0])
      const html = buildProductHtml(project)
      if (engineId !== 'custom') expect(html).toContain('dataset.visualStyle')
      else expect(html).toContain('window.MPF')
      expect(html).not.toMatch(/(?:@import|<link)[^\n]+https?:/)
    }
  })
})
