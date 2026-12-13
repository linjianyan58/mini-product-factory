import { describe, expect, it } from 'vitest'
import { asQuiz, engineFor } from './engines/registry'
import { freshCopy } from './project'
import { builtInTemplates, newTemplate, parseTemplate } from '../services/templates'

describe('模板库', () => {
  it('十三个内置模板都能发布，涵盖四个独立引擎', async () => {
    const templates = await builtInTemplates()
    expect(templates).toHaveLength(13)
    expect(templates.map(item => item.project.engineId).sort()).toEqual(['party','party','party','quiz','quiz','quiz','quiz','story','story','story','utility','utility','utility'])
    for (const item of templates) {
      expect(parseTemplate(JSON.parse(JSON.stringify(item))).project).toEqual(item.project)
      expect(engineFor(item.project.engineId).validate(item.project)).toEqual([])
    }
  })
  it('产品、模板和模板副本独立修改', async () => {
    const source = (await builtInTemplates())[0].project
    const template = newTemplate(source)
    const created = freshCopy(template.project)
    expect(new Set([source.id, template.project.id, created.id]).size).toBe(3)
    if (source.engineId !== 'quiz' || created.engineId !== 'quiz' || template.project.engineId !== 'quiz') throw new Error('expected quiz')
    created.config.questions[0].title = '自定义题目'
    expect(asQuiz(template.project).questions[0].title).toBe(asQuiz(source).questions[0].title)
    expect(source.config.questions[0].title).not.toBe('自定义题目')
  })
})
