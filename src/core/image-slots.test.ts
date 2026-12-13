import { describe, expect, it, vi } from 'vitest'
import {
  buildImagePlanPrompt, fillImageSlot, imagePrompt, missingImageSlots, parseImagePlanResponse,
  recommendImagePlan, recommendedImageSlots, slotOrientation,
} from './image-slots'
import { sampleProduct } from '../data/demo'
import { personalityProduct, wealthProduct } from '../data/templates/quiz'
import { lanternProduct } from '../data/templates/story'
import { budgetProduct } from '../data/templates/utility'
import { migrateQuiz } from './project'
import { requestImagePlan } from '../services/image-planning'
import type { requestConfiguration } from '../services/completion'

const existing = 'data:image/png;base64,existing'
const generated = 'data:image/png;base64,generated'

describe('自动补图位置', () => {
  it('测试覆盖题目、每个选项、结果与公共图片，按稳定 ID 插回', () => {
    const product = personalityProduct()
    const slots = missingImageSlots(product)
    expect(slots.filter(slot => slot.kind === 'option')).toHaveLength(18)
    expect(slots.filter(slot => slot.kind === 'question')).toHaveLength(6)
    expect(slots.filter(slot => slot.kind === 'result')).toHaveLength(4)
    const choice = slots.find(slot => slot.kind === 'option')!
    const text = product.config.questions[0].options[0].text
    expect(imagePrompt(product, choice)).toContain(text)
    product.config.questions.reverse()
    const next = fillImageSlot(product, choice, generated)
    if (next.engineId !== 'quiz') throw new Error('expected quiz')
    expect(next.config.questions.at(-1)?.options[0].image).toBe(generated)
    expect(next.config.questions.at(-1)?.options[1].image).toBe('')
  })

  it('剧情收集封面、横竖双背景、可见节点和结局，工具收集封面与横竖双背景', () => {
    const story = lanternProduct()
    const slots = missingImageSlots(story)
    expect(slots.map(item => item.kind)).toEqual(['cover', 'background', 'mobile-background', 'scene', 'scene', 'ending', 'ending'])
    const [cover, background, mobileBackground] = slots
    expect(background.key).not.toBe(mobileBackground.key)
    expect(slotOrientation(cover)).toBe('landscape')
    expect(slotOrientation(background)).toBe('landscape')
    expect(slotOrientation(mobileBackground)).toBe('portrait')
    expect(imagePrompt(story, background)).toContain('3:2 横版')
    expect(imagePrompt(story, mobileBackground)).toContain('2:3 竖版')
    const ending = slots.find(item => item.kind === 'ending')!
    expect(imagePrompt(story, ending)).toContain(story.config.nodes.find(node => node.id === ending.id)?.name)
    expect(missingImageSlots(budgetProduct()).map(item => item.kind)).toEqual(['cover', 'background', 'mobile-background'])
  })

  it('复用已有封面提示词，跳过生成期间手动填写或删除的位置，分别写回横竖背景', () => {
    const product = { ...lanternProduct(), coverPrompt: '我写好的封面提示词' }
    const [cover, background, mobileBackground, scene] = missingImageSlots(product)
    expect(imagePrompt(product, cover)).toBe(product.coverPrompt)
    product.info.cover = existing
    expect(fillImageSlot(product, cover, generated)).toBe(product)
    product.config.nodes = product.config.nodes.filter(node => node.id !== scene.id)
    expect(fillImageSlot(product, scene, generated)).toBe(product)
    expect(fillImageSlot(product, background, generated).theme.backgroundImage).toBe(generated)
    const filledMobile = fillImageSlot(product, mobileBackground, generated)
    expect(filledMobile.theme.mobileBackgroundImage).toBe(generated)
    expect(filledMobile.theme.backgroundImage).toBe('')
  })

  it('智能规划默认跳过普通文字选项，并按画面感与预算筛选题目配图', () => {
    const personality = personalityProduct()
    const plan = recommendImagePlan(personality)
    const chosen = recommendedImageSlots(personality, plan)
    expect(chosen.filter(item => item.kind === 'option')).toHaveLength(0)
    expect(chosen.filter(item => item.kind === 'question').length).toBeGreaterThan(0)
    expect(chosen.filter(item => item.kind === 'question').length).toBeLessThan(personality.config.questions.length)
    expect(chosen.filter(item => item.kind === 'result')).toHaveLength(personality.config.results.length)
    expect(chosen.some(item => item.kind === 'cover')).toBe(true)

    const wealth = wealthProduct()
    const wealthChosen = recommendedImageSlots(wealth)
    expect(wealthChosen.filter(item => item.kind === 'option')).toHaveLength(0)
    expect(wealthChosen.filter(item => item.kind === 'question')).toHaveLength(0)
    expect(wealthChosen.filter(item => item.kind === 'result')).toHaveLength(wealth.config.results.length)

    const archive = migrateQuiz(sampleProduct())
    const archiveChosen = recommendedImageSlots(archive)
    expect(archiveChosen.filter(item => item.kind === 'option')).toHaveLength(0)
    expect(archiveChosen.filter(item => item.kind === 'question').length).toBeLessThanOrEqual(6)
    expect(archiveChosen.filter(item => item.kind === 'question').length).toBeGreaterThan(0)
  })

  it('自动识别需要看图区分的视觉选项、同题已有图补齐及显式 needsImage 标记', () => {
    const product = personalityProduct()
    if (product.engineId !== 'quiz') throw new Error('expected quiz')

    product.config.questions[0].title = '看图选一套最合眼缘的房间配色风格'
    product.config.questions[1].options[0].image = existing
    product.config.questions[2].needsImage = true
    product.config.questions[3].needsImage = false
    product.config.questions[3].options[1].needsImage = true

    const plan = recommendImagePlan(product)
    const slots = missingImageSlots(product)
    const isRecommended = (kind: string, id: string, optionId?: string) => {
      const target = slots.find(item => item.kind === kind && item.id === id && item.optionId === optionId)
      return target ? plan.decisions[target.key]?.recommended : undefined
    }

    for (const option of product.config.questions[0].options) {
      expect(isRecommended('option', product.config.questions[0].id, option.id)).toBe(true)
    }
    expect(isRecommended('question', product.config.questions[0].id)).toBe(false)
    for (const option of product.config.questions[1].options.slice(1)) {
      expect(isRecommended('option', product.config.questions[1].id, option.id)).toBe(true)
    }
    expect(isRecommended('question', product.config.questions[2].id)).toBe(true)
    expect(isRecommended('question', product.config.questions[3].id)).toBe(false)
    expect(isRecommended('option', product.config.questions[3].id, product.config.questions[3].options[1].id)).toBe(true)
    expect(isRecommended('option', product.config.questions[3].id, product.config.questions[3].options[0].id)).toBe(false)

    const story = lanternProduct()
    expect(recommendedImageSlots(story)).toHaveLength(missingImageSlots(story).length)
    const utility = budgetProduct()
    expect(recommendedImageSlots(utility)).toHaveLength(missingImageSlots(utility).length)
  })

  it('支持 AI 智能规划提示词、省略普通选项、格式错误修复及无空白跳过请求', async () => {
    const product = personalityProduct()
    const { prompt, idMap } = buildImagePlanPrompt(product)
    expect(prompt).toContain('q1')
    expect(prompt).toContain('q1-o1')

    const parsed = parseImagePlanResponse({
      summary: '只保留关键场景题与结果封面',
      decisions: [
        { id: 'cover', recommended: true, reason: '封面必留' },
        { id: 'q1', recommended: true, reason: '周末场景适合画面' },
        { id: 'q2', recommended: false, reason: '偏观点判断可跳过' },
        { id: 'q1-o2', recommended: true, reason: '需要配图补充氛围' },
      ],
    }, product, idMap)
    expect(parsed.source).toBe('ai')
    expect(parsed.decisions[idMap['q1']].recommended).toBe(true)
    expect(parsed.decisions[idMap['q2']].recommended).toBe(false)
    expect(parsed.decisions[idMap['q1-o2']].recommended).toBe(true)
    expect(parsed.decisions[idMap['q1-o1']].recommended).toBe(false)
    expect(parsed.decisions[idMap['q1-o1']].source).toBe('ai')

    const api = { provider: 'deepseek' as const, endpoint: 'https://example.invalid/v1', model: 'mock', key: 'test' }
    const request = vi.fn<typeof requestConfiguration>()
      .mockResolvedValueOnce('not-json')
      .mockResolvedValueOnce(JSON.stringify({
        summary: '修复后的规划',
        decisions: [{ id: 'cover', recommended: true, reason: '保留封面' }, { id: 'q1', recommended: false, reason: '跳过' }],
      }))
    const aiResult = await requestImagePlan({ api, project: product, signal: new AbortController().signal, request })
    expect(request).toHaveBeenCalledTimes(2)
    expect(aiResult.source).toBe('ai')
    expect(aiResult.decisions[idMap['q1']].recommended).toBe(false)

    const empty = budgetProduct()
    empty.info.cover = existing
    empty.theme.backgroundImage = existing
    empty.theme.mobileBackgroundImage = existing
    const skippedRequest = vi.fn<typeof requestConfiguration>()
    const noGap = await requestImagePlan({ api, project: empty, signal: new AbortController().signal, request: skippedRequest })
    expect(skippedRequest).not.toHaveBeenCalled()
    expect(Object.keys(noGap.decisions)).toHaveLength(0)
  })
})
