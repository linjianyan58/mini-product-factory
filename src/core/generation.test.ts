import { describe, expect, it, vi } from 'vitest'
import { buildCreationPrompt } from './assistant'
import { buildProductHtml } from './export'
import { parseProject } from './project'
import { themes } from '../data/themes'
import { personalityProduct } from '../data/templates/quiz'
import { lanternProduct } from '../data/templates/story'
import { budgetProduct } from '../data/templates/utility'
import { generateProject, validateGeneratedProject } from '../services/product-generation'
import { requestCover } from '../services/image-generation'
import { requestConfiguration } from '../services/completion'
import { providerSettings } from '../services/providers'

const api = { endpoint: 'https://example.invalid/v1', model: 'mock-model', key: 'test-only' }
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lMcAAAAASUVORK5CYII='
const signal = () => new AbortController().signal

function draft() {
  const project = lanternProduct()
  return { engineId: project.engineId, config: project.config, info: project.info, themeId: 'modern',
    coverPrompt: '横版封面，蓝灰薄雾里的灯塔与暖色轮船剪影。' }
}

describe('创建页 AI 生成', () => {
  it('默认交给模型选引擎，指定引擎时缩小生成 Schema', () => {
    const automatic = buildCreationPrompt('做一个新产品', themes)
    expect(automatic).toContain('"const":"story"')
    expect(automatic).toContain('"const":"quiz"')
    expect(automatic).toContain('"const":"utility"')
    expect(automatic).toContain('"const":"party"')
    expect(automatic).toContain('"coverPrompt"')
    expect(buildCreationPrompt('做一个新产品', themes, 'story')).not.toContain('"const":"quiz"')
  })

  it('用校验错误修正一次，再返回完整可编辑项目', async () => {
    const attempted = draft()
    attempted.config.startId = 'missing'
    const request = vi.fn<typeof requestConfiguration>()
      .mockResolvedValueOnce(JSON.stringify(attempted))
      .mockResolvedValueOnce(JSON.stringify(draft()))
    const onRepair = vi.fn()
    const result = await generateProject({ api, brief: '制作一款互动产品', themes, signal: signal(), request, onRepair })
    expect(onRepair).toHaveBeenCalledOnce()
    expect(request.mock.calls[1][1]).toContain('有效的开始节点')
    expect(result).toMatchObject({ engineId: 'story', coverPrompt: draft().coverPrompt })
    expect(parseProject(JSON.parse(JSON.stringify(result))).coverPrompt).toBe(result.coverPrompt)
    expect(buildProductHtml(result)).not.toContain(result.coverPrompt)
  })

  it('遇到模型返回长度超限时自动精简重试，并为 4 合 1 聚会百宝箱补足完整题库', async () => {
    const compactParty = {
      engineId: 'party',
      themeId: 'tabletop',
      info: {
        name: '聚会游戏百宝箱', subtitle: '4合1离线聚会合集', description: '单设备轮流玩的聚会小游戏合集',
        cover: '', opening: '', instructions: '', duration: '15分钟', resultNote: '', disclaimer: '', brand: '',
      },
      config: {
        minPlayers: 2, maxPlayers: 10, rounds: 3, turnSeconds: 45, winMode: 'elimination', allowSkip: true,
        roles: [
          { id: 'c1', name: '平民', team: 'civilian', count: 3, secretWord: '可乐', hint: '', description: '' },
          { id: 's1', name: '卧底', team: 'spy', count: 1, secretWord: '雪碧', hint: '', description: '' },
        ],
        prompts: [{ id: 'p1', category: '线索', text: '用一句话描述你的词。', seconds: 45 }],
        outcomes: { civilianWin: '平民胜', spyWin: '卧底胜', pointsWin: '积分胜', draw: '平局' },
        toolbox: {
          enabled: true,
          games: ['truth-dare', 'undercover', 'tacit', 'lottery'],
          truths: ['AI 原创真心话 1'],
          dares: ['AI 原创大冒险 1'],
          undercoverPairs: [{ id: 'ai_p1', civilian: '拿铁', spy: '美式', hint: '咖啡' }],
          tacitQuestions: [{ id: 'ai_t1', text: 'AI 原创默契题', options: ['A', 'B'] }],
          lotteryItems: ['AI 原创签文'],
        },
      },
      coverPrompt: '暖白与活力橙现代桌游插画封面。',
    }
    const request = vi.fn<typeof requestConfiguration>()
      .mockRejectedValueOnce(new Error('生成内容超出模型的返回长度。请缩小需求范围后重试。'))
      .mockResolvedValueOnce(JSON.stringify(compactParty))
    const onRepair = vi.fn()
    const brief = '创建《聚会游戏百宝箱》4种游戏，内置120条真心话大冒险、60组卧底词语、60道默契挑战，暖白与活力橙配色。'
    const result = await generateProject({ api, brief, themes, signal: signal(), request, onRepair })
    expect(onRepair).toHaveBeenCalledOnce()
    expect(request.mock.calls[1][1]).toContain('精简每类数组条数')
    expect(result.engineId).toBe('party')
    if (result.engineId !== 'party') throw new Error('expected party')
    expect(result.theme.primary).toBe('#f06424')
    expect(result.config.toolbox?.truths[0]).toBe('AI 原创真心话 1')
    expect((result.config.toolbox?.truths.length ?? 0) + (result.config.toolbox?.dares.length ?? 0)).toBeGreaterThanOrEqual(120)
    expect(result.config.toolbox?.undercoverPairs.length).toBeGreaterThanOrEqual(60)
    expect(result.config.toolbox?.tacitQuestions.length).toBeGreaterThanOrEqual(60)
  })

  it('允许导入没有封面提示词的旧格式，并按实际主题提供提示词', async () => {
    const tool = budgetProduct()
    const result = await validateGeneratedProject(JSON.stringify(tool), themes)
    expect(result.coverPrompt).toContain(tool.info.name)
    expect(result.coverPrompt).toContain(tool.theme.primary)
    await expect(validateGeneratedProject(JSON.stringify(tool), themes, 'story')).rejects.toThrow(/引擎/)
  })

  it('测验未满足选项数、结果描述字数或指定字段时，带报错自动修正重试一次', async () => {
    const base = personalityProduct()
    if (base.engineId !== 'quiz') throw new Error('expected quiz')
    const shortQuiz = {
      engineId: base.engineId,
      themeId: 'modern',
      info: { ...base.info, name: 'AI 乱改的名字' },
      config: {
        ...base.config,
        questions: base.config.questions.map((q, i) => i === 0 ? { ...q, options: q.options.slice(0, 2) } : q),
      },
      coverPrompt: '3:2 横版封面插画。',
    }
    const fixedQuiz = {
      ...shortQuiz,
      config: {
        ...base.config,
        questions: base.config.questions.map((q, qIdx) => ({
          ...q,
          options: q.options.length >= 4 ? q.options : [
            ...q.options,
            { ...q.options[0], id: `${q.id}_opt4_${qIdx}`, text: '补充第四个差异化选项' },
          ],
        })),
        reportLabels: { ...base.config.reportLabels, era: '今生天赋', identity: '小缺点', occupation: '最配伙伴' },
        results: base.config.results.map(r => ({
          ...r,
          era: '直觉敏锐善于察言观色',
          identity: '容易内心戏过多而犹豫',
          occupation: '温和坚定的倾听型搭档',
          story: '你拥有细腻稳定的感受力，在面对人际与生活岔路口时总能兼顾分寸与温度，即便偶尔反复推敲细节，最终依然会忠于自己真实的节奏走下去。',
        })),
      },
    }
    const request = vi.fn<typeof requestConfiguration>()
      .mockResolvedValueOnce(JSON.stringify(shortQuiz))
      .mockResolvedValueOnce(JSON.stringify(fixedQuiz))
    const onRepair = vi.fn()
    const result = await generateProject({
      api,
      brief: '做一个性格测试',
      themes,
      preferred: 'quiz',
      spec: {
        productName: '锁定原名测试',
        minOptions: 4,
        storyMinChars: 60,
        customResultFields: ['今生天赋', '小缺点', '最配伙伴'],
      },
      signal: signal(),
      request,
      onRepair,
    })
    expect(onRepair).toHaveBeenCalledOnce()
    expect(request.mock.calls[1][1]).toContain('至少 4 个选项')
    expect(result.info.name).toBe('锁定原名测试')
  })

  it.each([
    ['agnes', 'https://api.agnes-ai.cn/v1/chat/completions', 'agnes-3.0-flash', { max_tokens: 16384 }],
    ['deepseek', 'https://api.deepseek.com/chat/completions', 'deepseek-flash', { response_format: { type: 'json_object' }, max_tokens: 16384 }],
    ['mimo', 'https://api.xiaomimimo.com/v1/chat/completions', 'mimo-v2.6-flash', { response_format: { type: 'json_object' }, max_completion_tokens: 16384 }],
  ] as const)('按 %s 的官方地址和参数发送配置请求', async (provider, address, model, options) => {
    const transport = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      choices: [{ finish_reason: 'stop', message: { reasoning_content: 'internal', content: '{"test":true}' } }],
    })))
    await expect(requestConfiguration({ ...providerSettings('text', provider), key: 'test-only' }, '返回 JSON', signal(), transport))
      .resolves.toBe('{"test":true}')
    const [url, request] = transport.mock.calls[0]
    expect(url).toBe(address)
    expect(JSON.parse(String(request?.body))).toMatchObject({ model, ...options })
  })
})

describe('图片接口', () => {
  it('直连图片接口，把 Base64 位图转换成 Data URL', async () => {
    const transport = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ data: [{ b64_json: png }] })))
    await expect(requestCover(api, '灯塔', signal(), transport)).resolves.toBe('data:image/png;base64,' + png)
    const [url, options] = transport.mock.calls[0]
    expect(url).toBe('https://example.invalid/v1/images/generations')
    expect(options?.headers).toMatchObject({ Authorization: 'Bearer test-only' })
    expect(JSON.parse(String(options?.body))).toEqual({ model: api.model, prompt: '灯塔', n: 1, size: '1536x1024' })
  })
  it('拒绝外部地址响应和非位图内容', async () => {
    const urlOnly = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ data: [{ url: 'https://example.invalid/cover.png' }] })))
    const wrongType = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ data: [{ b64_json: btoa('<svg></svg>') }] })))
    await expect(requestCover(api, '灯塔', signal(), urlOnly)).rejects.toThrow(/b64_json/)
    await expect(requestCover(api, '灯塔', signal(), wrongType)).rejects.toThrow(/位图/)
  })
  it('Agnes 文生图用档位、宽高比与 return_base64 请求离线可嵌入图片，支持竖版背景方向', async () => {
    const transport = vi.fn<typeof fetch>().mockImplementation(async () => new Response(JSON.stringify({ data: [{ url: null, b64_json: png }] })))
    await expect(requestCover({ ...providerSettings('image', 'agnes'), key: 'test-only' }, '灯塔', signal(), transport))
      .resolves.toBe('data:image/png;base64,' + png)
    const [url, request] = transport.mock.calls[0]
    expect(url).toBe('https://api.agnes-ai.cn/v1/images/generations')
    expect(JSON.parse(String(request?.body))).toEqual({ model: 'agnes-image-2.5-flash', prompt: '灯塔', size: '1K', ratio: '3:2', return_base64: true })

    await expect(requestCover({ ...providerSettings('image', 'agnes'), key: 'test-only' }, '竖版夜景', signal(), transport, 'portrait'))
      .resolves.toBe('data:image/png;base64,' + png)
    expect(JSON.parse(String(transport.mock.calls[1][1]?.body))).toEqual({
      model: 'agnes-image-2.5-flash', prompt: '竖版夜景', size: '1K', ratio: '2:3', return_base64: true,
    })

    await expect(requestCover(api, '竖版夜景', signal(), transport, 'portrait')).resolves.toBe('data:image/png;base64,' + png)
    expect(JSON.parse(String(transport.mock.calls[2][1]?.body))).toEqual({
      model: api.model, prompt: '竖版夜景', n: 1, size: '1024x1536',
    })

    await expect(requestCover({ ...providerSettings('image', 'agnes'), serverManaged: true }, '竖版服务', signal(), transport, 'portrait'))
      .resolves.toBe('data:image/png;base64,' + png)
    expect(transport.mock.calls[3][0]).toBe('/api/models/image')
    expect(JSON.parse(String(transport.mock.calls[3][1]?.body))).toEqual({
      provider: 'agnes', prompt: '竖版服务', orientation: 'portrait',
    })
  })
  it('限流和鉴权暂停批次，单张生成错误可继续', async () => {
    for (const status of [429, 401, 500]) {
      const transport = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status }))
      await expect(requestCover(api, '灯塔', signal(), transport)).rejects.toMatchObject({ pauseBatch: status !== 500 })
    }
  })
})
