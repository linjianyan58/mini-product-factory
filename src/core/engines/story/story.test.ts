import { describe, expect, it } from 'vitest'
import { lanternConfig, lanternProduct } from '../../../data/templates/story'
import { buildProductHtml } from '../../export'
import { parseProject } from '../../project'
import { checkStory } from './check'
import { advanceStory, exploreStory, startStory } from './run'

describe('互动剧情', () => {
  it('状态变化经过比较规则后触发两种不同结局', () => {
    const config = lanternConfig()
    const choice = advanceStory(config, startStory(config))
    const repair = advanceStory(config, choice, 'repair')
    const ask = advanceStory(config, choice, 'ask')
    expect(repair).toMatchObject({ id: 'light', values: { courage: 15 }, path: ['start','choice','check','light'] })
    expect(ask).toMatchObject({ id: 'harbor', values: { courage: 3 } })
    expect(exploreStory(config).endings.size).toBe(2)
    expect(checkStory(config)).toEqual([])
  })
  it('校验无效引用、错误开始节点及断开的出口', () => {
    const config = lanternConfig()
    config.startId = 'missing'
    config.nodes[1].options[0].next = 'missing'
    config.nodes[2].rules[0].variable = 'missing'
    const issues = checkStory(config)
    expect(issues.some(issue => /开始节点/.test(issue.message))).toBe(true)
    expect(issues.some(issue => /未连接/.test(issue.message))).toBe(true)
    expect(issues.some(issue => /未定义/.test(issue.message))).toBe(true)
  })
  it('检出条件循环和结构可达但状态不可达的结局', () => {
    const config = lanternConfig()
    config.nodes[2].rules[0].next = 'check'
    expect(advanceStory(config, advanceStory(config, startStory(config)), 'repair').error).toMatch(/循环/)
    expect(checkStory(config).some(issue => /无法从开始节点到达/.test(issue.message))).toBe(true)
    const configured = lanternConfig()
    configured.nodes[2].rules[0].value = 30
    expect(checkStory(configured).find(issue => issue.target === 'light')?.level).toBe('error')
  })
  it('结构化比较符由引擎 Schema 校验，导出只包含剧情播放器', () => {
    const project = lanternProduct()
    expect(parseProject(project)).toEqual(project)
    const html = buildProductHtml(project)
    expect(html).toContain('进入剧情')
    expect(html).not.toContain('提交并查看结果')
    const invalid = JSON.parse(JSON.stringify(project))
    invalid.config.nodes[2].rules[0].op = 'javascript'
    expect(() => parseProject(invalid)).toThrow(/op/)
  })
  it('在不同分支汇合时也检出具体状态的循环', () => {
    const config = lanternConfig()
    const [start, a, b, light, harbor] = config.nodes
    a.options[0] = { ...a.options[0], changes: {}, next: b.id }
    a.options[1] = { ...a.options[1], changes: {}, next: light.id }
    b.type = 'choice'
    b.options = [{ ...a.options[0], next: a.id }, { ...a.options[1], next: harbor.id }]
    start.type = 'choice'
    start.options = [{ ...a.options[0], next: a.id }, { ...a.options[1], next: b.id }]
    const run = exploreStory(config)
    expect(run.endings.size).toBe(2)
    expect([...run.problems.values()].join(' ')).toContain('无限往返')
  })
})
