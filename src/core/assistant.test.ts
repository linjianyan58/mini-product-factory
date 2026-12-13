import { describe, expect, it, vi } from 'vitest'
import {
  allSelected, assistantSchema, buildPrompt, extractImplicitSpec, mergeAssistant,
  parseAssistantDraft, recommendEngine, type AssistantSpec,
} from './assistant'
import { themes } from '../data/themes'
import { personalityProduct } from '../data/templates/quiz'
import { lanternProduct } from '../data/templates/story'
import { budgetProduct } from '../data/templates/utility'
import { checkProject } from './qa'
import { completionUrl, requestConfiguration } from '../services/completion'

describe('配置助手', () => {
  it('推荐对应引擎并从注册 Schema 生成可复制的 JSON Schema', () => {
    expect(recommendEngine('制作一个有选项和不同结局的剧情冒险')).toBe('story')
    expect(recommendEngine('设计旅行预算计算器')).toBe('utility')
    expect(recommendEngine('做个人格测试，报告包含一段故事')).toBe('quiz')
    expect(recommendEngine('做一个朋友聚会谁是卧底桌游小游戏')).toBe('party')
    for (const id of ['quiz','story','utility','party'] as const) {
      expect(assistantSchema(id, themes)).toMatchObject({ properties: { engineId: { const: id }, config: { type: 'object' } } })
    }
    expect(buildPrompt('设计旅行预算计算器', 'utility', themes)).toContain('JSON Schema')
  })
  it('解析 JSON 之后按引擎校验，拒绝未知引擎和坏节点引用', async () => {
    const draft = lanternProduct()
    const envelope = { engineId: draft.engineId, info: draft.info, config: draft.config, themeId: draft.theme.id }
    expect(parseAssistantDraft(JSON.stringify(envelope), themes).config).toEqual(draft.config)
    expect(() => parseAssistantDraft(JSON.stringify({...envelope, engineId:'other'}),themes)).toThrow(/引擎/)
    expect(() => parseAssistantDraft(JSON.stringify({...envelope, config:{}}),themes,'story')).toThrow(/config/)
    draft.config.nodes[0].next = 'missing'
    expect((await checkProject(parseAssistantDraft(JSON.stringify(draft),themes,'story'))).some(issue => issue.level === 'error')).toBe(true)
  })
  it('选择性接收主题，保留目标产品 ID、内容、结局和文案', () => {
    const target = lanternProduct()
    const draft = lanternProduct()
    draft.info.name = 'AI 提议的名字'
    draft.theme = themes.find(theme => theme.id === 'pixel')!
    const merged = mergeAssistant(target, draft, { info: false, content: false, results: false, theme: true })
    expect(merged).toEqual({ ...target, theme: draft.theme })
    expect(target.theme.id).not.toBe('pixel')
    expect(() => mergeAssistant(target, budgetProduct(), allSelected)).toThrow(/相同引擎/)
  })
  it('提取结构化约束、锁定产品名称并校验测验选项数/字数/自定义结果字段', () => {
    const spec = extractImplicitSpec('设计《灵感星座馆》，共 6 道题，每题 4 个选项，4 个结果，每个结果描述 80–120 字，结果字段：今生天赋、小缺点、最配伙伴')
    expect(spec).toEqual({
      productName: '灵感星座馆',
      questionCount: 6,
      minOptions: 4,
      resultCount: 4,
      storyMinChars: 80,
      storyMaxChars: 120,
      customResultFields: ['今生天赋', '小缺点', '最配伙伴'],
    })

    const quiz = personalityProduct()
    if (quiz.engineId !== 'quiz') throw new Error('expected quiz')
    const baseDraft = {
      ...quiz,
      info: { ...quiz.info, name: 'AI 擅自改的名字' },
      config: {
        ...quiz.config,
        questions: quiz.config.questions.map((question, qIdx) => ({
          ...question,
          options: question.options.length >= 4 ? question.options : [
            ...question.options,
            { ...question.options[0], id: `${question.id}_opt4_${qIdx}`, text: '补充第四个差异化选项' },
          ],
        })),
        reportLabels: { ...quiz.config.reportLabels, era: '今生天赋', identity: '小缺点', occupation: '最配伙伴' },
        results: quiz.config.results.map(result => ({
          ...result,
          era: '共情力很强',
          identity: '容易想太多',
          occupation: '沉稳务实的伙伴',
          story: '这是一段充实而具体的结果故事描述，详细刻画了你在面对选择时的直觉习惯、情绪节奏、与人相处的微妙分寸，以及在日常疲惫时刻如何慢慢找回内心的笃定感与生活光亮，即使身处喧嚣也能保持清醒。',
        })),
      },
    }

    const strictSpec: AssistantSpec = {
      productName: '锁定原名测试',
      minOptions: 4,
      storyMinChars: 80,
      customResultFields: ['今生天赋', '小缺点', '最配伙伴'],
    }
    const promptText = buildPrompt('做一个测试', 'quiz', themes, strictSpec)
    expect(promptText).toContain('锁定原名测试')
    expect(promptText).toContain('今生天赋')
    expect(promptText).toContain('至少提供 4 个差异化选项')

    const passed = parseAssistantDraft(JSON.stringify(baseDraft), themes, 'quiz', strictSpec)
    expect(passed.info.name).toBe('锁定原名测试')

    const tooShortStory = {
      ...baseDraft,
      config: {
        ...baseDraft.config,
        results: baseDraft.config.results.map((r, i) => i === 0 ? { ...r, story: '太短了只有十几个字。' } : r),
      },
    }
    expect(() => parseAssistantDraft(JSON.stringify(tooShortStory), themes, 'quiz', strictSpec)).toThrow(/80 字/)

    const missingField = {
      ...baseDraft,
      config: {
        ...baseDraft.config,
        results: baseDraft.config.results.map((r, i) => i === 0 ? { ...r, occupation: '' } : r),
      },
    }
    expect(() => parseAssistantDraft(JSON.stringify(missingField), themes, 'quiz', strictSpec)).toThrow(/最配伙伴/)

    const onlyTwoOptions = {
      ...baseDraft,
      config: {
        ...baseDraft.config,
        questions: baseDraft.config.questions.map((q, i) => i === 0 ? { ...q, options: q.options.slice(0, 2) } : q),
      },
    }
    expect(() => parseAssistantDraft(JSON.stringify(onlyTwoOptions), themes, 'quiz', strictSpec)).toThrow(/至少 4 个选项/)
  })
})

describe('可选 Chat Completions 传输', () => {
  it('用指定地址发送请求并解析 JSON 文本，凭据仅进入 Authorization', async () => {
    const transport = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ choices: [{
      finish_reason: 'stop', message: { content: '{"engineId":"story"}' },
    }] })))
    const settings = { endpoint: 'https://example.invalid/v1/', model: 'mock', key: 'unit-test-placeholder' }
    await expect(requestConfiguration(settings, '需求', new AbortController().signal, transport)).resolves.toBe('{"engineId":"story"}')
    const [url, request] = transport.mock.calls[0]
    expect(url).toBe('https://example.invalid/v1/chat/completions')
    expect(request?.headers).toMatchObject({Authorization:'Bearer unit-test-placeholder'})
    expect(request?.body).not.toContain(settings.key)
    expect(request?.redirect).toBe('error')
  })
  it('阻止不安全地址并为连接失败提供外部模式回退', async () => {
    expect(() => completionUrl('http://remote.invalid')).toThrow(/HTTPS/)
    expect(completionUrl('https://example.invalid')).toBe('https://example.invalid/v1/chat/completions')
    expect(completionUrl('http://127.0.0.1:1000/v1/chat/completions')).toMatch(/\/v1\/chat\/completions$/)
    const transport = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('network'))
    await expect(requestConfiguration({endpoint:'https://example.invalid', key:'test', model:'test'}, '任务',
      new AbortController().signal, transport)).rejects.toThrow(/CORS.*外部 AI/)
  })
})
