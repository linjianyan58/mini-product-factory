import { describe, expect, it } from 'vitest'
import archiveRaw from '../data/demo/archive.json'
import { parseConfig } from './schema'
import { scoreQuiz, type Answers } from './scoring'
import { composeStoryFragments } from './story-composer'

describe('Story Fragment Composer 扩展', () => {
  const archive = parseConfig(archiveRaw)

  it('不修改 scoreQuiz 原有评分结果，且不同作答组合出不同的前世故事片段', () => {
    const exploreAnswers: Answers = Object.fromEntries(archive.questions.map(q => [q.id, q.options[0].id]))
    exploreAnswers.q4 = 'o3' // 夹叶古图
    const empathyAnswers: Answers = Object.fromEntries(archive.questions.map(q => [q.id, q.options[1].id]))
    empathyAnswers.q4 = 'o2' // 手抄医册

    const reportA = scoreQuiz(archive, exploreAnswers)
    const reportB = scoreQuiz(archive, empathyAnswers)

    // Verify original scoring remains deterministic & intact
    const archiveWithoutComposer = { ...archive, storyComposer: undefined }
    expect(scoreQuiz(archiveWithoutComposer, exploreAnswers)).toEqual(reportA)
    expect(scoreQuiz(archiveWithoutComposer, empathyAnswers)).toEqual(reportB)

    const composedA = composeStoryFragments(archive.storyComposer, reportA, exploreAnswers)
    const composedB = composeStoryFragments(archive.storyComposer, reportB, empathyAnswers)

    expect(composedA).toHaveLength(4)
    expect(composedB).toHaveLength(4)
    expect(composedA.map(item => item.slot)).toEqual(['opening', 'turning', 'detail', 'ending'])
    expect(composedA.find(item => item.slot === 'detail')?.fragment.id).toBe('frag-detail-q4-map')
    expect(composedB.find(item => item.slot === 'detail')?.fragment.id).toBe('frag-detail-q4-book')
    expect(composedA.map(item => item.fragment.id)).not.toEqual(composedB.map(item => item.fragment.id))
  })

  it('未启用或无片段时返回空数组，且按 priority 优先匹配', () => {
    const report = scoreQuiz(archive, { q1: 'o1' })
    expect(composeStoryFragments(undefined, report, { q1: 'o1' })).toEqual([])
    expect(composeStoryFragments({ enabled: false, title: '测试', fragments: archive.storyComposer?.fragments ?? [] }, report, { q1: 'o1' })).toEqual([])

    const custom = composeStoryFragments({
      enabled: true,
      title: '自定义',
      fragments: [
        { id: 'low', slot: 'opening', title: '低优', text: '低优先级片段', priority: 10 },
        { id: 'high', slot: 'opening', title: '高优', text: '高优先级片段', priority: 80 },
      ],
    }, report, { q1: 'o1' })
    expect(custom).toHaveLength(1)
    expect(custom[0].fragment.id).toBe('high')
  })
})
