import type { Issue, ImageRef } from '../../validation'
import type { StoryConfig } from './schema'
import { edges, exploreStory, mapNodes } from './run'

export const storyImages = (config: StoryConfig): ImageRef[] => config.nodes.map(node => ({
  url: node.image, section: 'story-flow', target: node.id, label: `「${node.name || node.id}」配图`,
}))

export function checkStory(config: StoryConfig): Issue[] {
  const issues: Issue[] = []
  const nodes = mapNodes(config)
  const start = nodes.get(config.startId)
  const variables = new Set(config.variables.map(variable => variable.id))
  const add = (message: string, target?: string, level: Issue['level'] = 'error', section = 'story-flow') =>
    issues.push({ level, section, target, message })
  if (nodes.size !== config.nodes.length) add('剧情节点 ID 重复。')
  if (variables.size !== config.variables.length) add('状态变量 ID 重复。', undefined, 'error', 'story-vars')
  if (!start || start.type !== 'start' || config.nodes.filter(node => node.type === 'start').length !== 1) add('需要且只能有一个有效的开始节点。', config.startId || undefined)
  for (const variable of config.variables) if (!variable.name.trim()) add('请填写状态变量名称。', variable.id, 'error', 'story-vars')
  const endings = config.nodes.filter(node => node.type === 'ending')
  if (!endings.length) add('至少需要一个结局。', undefined, 'error', 'story-endings')
  for (const node of config.nodes) {
    const name = `「${node.name || node.id}」`
    if (!node.name.trim()) add(`${name}缺少节点名称。`, node.id)
    if (node.type !== 'condition' && !node.text.trim()) add(`${name}缺少可展示的剧情正文。`, node.id)
    if (node.type === 'choice') {
      if (node.options.length < 2) add(`${name}至少需要两个行动选项。`, node.id)
      if (new Set(node.options.map(option => option.id)).size < node.options.length) add(`${name}有重复行动 ID。`, node.id)
      for (const option of node.options) {
        if (!option.label.trim()) add(`${name}有空白行动名称。`, node.id)
        if (Object.keys(option.changes).some(key => !variables.has(key))) add(`${name}行动引用了未定义的状态变量。`, node.id)
      }
    }
    if (node.type === 'condition') {
      if (!node.rules.length) add(`${name}至少需要一条条件及一个默认去向。`, node.id)
      if (new Set(node.rules.map(rule => rule.id)).size < node.rules.length) add(`${name}有重复条件 ID。`, node.id)
      if (node.rules.some(rule => !variables.has(rule.variable))) add(`${name}条件引用了未定义的状态变量。`, node.id)
    }
    if (edges(node).some(next => !next || !nodes.has(next))) add(`${name}存在未连接或无效的出口。`, node.id)
  }
  if (issues.some(issue => issue.level === 'error')) return issues
  const reachable = new Set<string>()
  const pending = [config.startId]
  while (pending.length) {
    const id = pending.pop()!
    if (reachable.has(id)) continue
    reachable.add(id)
    for (const next of edges(nodes.get(id)!)) pending.push(next)
  }
  const canEnd = new Set(endings.map(node => node.id))
  for (let pass = 0; pass < nodes.size; pass += 1) {
    const before = canEnd.size
    for (const node of config.nodes) if (edges(node).some(next => canEnd.has(next))) canEnd.add(node.id)
    if (before === canEnd.size) break
  }
  const tested = exploreStory(config)
  for (const node of config.nodes) {
    if (!reachable.has(node.id)) add(`「${node.name}」无法从开始节点到达。`, node.id, node.type === 'ending' ? 'error' : 'warning')
    else if (!canEnd.has(node.id)) add(`「${node.name}」没有通向任何结局的路径，可能形成死循环。`, node.id)
    else if (!tested.reached.has(node.id)) add(`当前变量规则下未发现通往「${node.name}」的路径。`, node.id,
      tested.complete && node.type === 'ending' ? 'error' : 'warning')
  }
  for (const [id, problem] of tested.problems) {
    if (!canEnd.has(id)) continue
    add(problem, id, problem.includes('无限往返') && tested.endings.size ? 'warning' : 'error')
  }
  if (!tested.complete) add('路径状态超出自动模拟上限，请在实时预览中测试复杂分支。', undefined, 'warning')
  return issues
}
