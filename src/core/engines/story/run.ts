import type { StoryConfig, StoryNode, StoryRule } from './schema'

export type StoryState = { id: string; values: Record<string, number>; path: string[]; error?: string }
const STEP_LIMIT = 500
const VALUE_LIMIT = 1e12
const operations: Record<StoryRule['op'], (a: number, b: number) => boolean> = {
  '>': (a,b) => a > b, '>=': (a,b) => a >= b, '<': (a,b) => a < b, '<=': (a,b) => a <= b,
  '==': (a,b) => a === b, '!=': (a,b) => a !== b,
}

export const mapNodes = (config: StoryConfig) => new Map(config.nodes.map(node => [node.id, node]))

export function edges(node: StoryNode) {
  if (node.type === 'ending') return []
  if (node.type === 'choice') return node.options.map(option => option.next)
  if (node.type === 'condition') return [...node.rules.map(rule => rule.next), node.next]
  return [node.next]
}

export function startStory(config: StoryConfig): StoryState {
  const initial = Object.fromEntries(config.variables.map(variable => [variable.id, variable.initial]))
  return follow({ id: '', path: [], values: initial }, config.startId, mapNodes(config))
}

export function follow(state: StoryState, next: string, nodes: Map<string, StoryNode>): StoryState {
  const path = [...state.path]
  const checked = new Set<string>()
  while (true) {
    const node = nodes.get(next)
    if (!node) return { ...state, id: next, path, error: '剧情连接缺失，无法继续。' }
    if (path.length >= STEP_LIMIT || checked.has(next)) return { ...state, id: next, path, error: '剧情循环超过安全上限，请重新开始。' }
    path.push(next)
    if (node.type !== 'condition') return { ...state, id: next, path }
    checked.add(next)
    next = node.rules.find(rule => Object.hasOwn(state.values, rule.variable) && operations[rule.op](state.values[rule.variable], rule.value))?.next ?? node.next
  }
}

export function advanceStory(config: StoryConfig, state: StoryState, optionId?: string, nodes = mapNodes(config)): StoryState {
  const node = nodes.get(state.id)
  if (!node || state.error || node.type === 'ending') return state
  if (node.type !== 'choice') return follow(state, node.next, nodes)
  const option = node.options.find(item => item.id === optionId)
  if (!option) return state
  const values = { ...state.values }
  for (const [id, delta] of Object.entries(option.changes)) {
    if (!Object.hasOwn(values, id)) return { ...state, error: '剧情引用了未定义的变量。' }
    const score = values[id] + delta
    if (!Number.isFinite(score) || Math.abs(score) > VALUE_LIMIT) return { ...state, error: '状态变量超出可计算范围。' }
    values[id] = score
  }
  return follow({ ...state, values }, option.next, nodes)
}

export function exploreStory(config: StoryConfig, limit = 4096) {
  const nodes = mapNodes(config)
  const keyOf = (state: StoryState) => JSON.stringify([state.id, state.values])
  const queue = [startStory(config)]
  const transitions = new Map<string, { id: string; exits: string[] }>()
  const reached = new Set<string>()
  const endings = new Map<string, StoryState>()
  const problems = new Map<string, string>()
  let work = 0
  let cursor = 0
  for (; cursor < queue.length && work < limit; cursor += 1) {
    const state = queue[cursor]
    state.path.forEach(id => reached.add(id))
    if (state.error) { problems.set(state.id, state.error); continue }
    const key = keyOf(state)
    if (transitions.has(key)) continue
    const exits: string[] = []
    transitions.set(key, { id: state.id, exits })
    work += 1
    const node = nodes.get(state.id)!
    if (node.type === 'ending') { endings.set(node.id, state); continue }
    const options = node.type === 'choice' ? node.options.map(option => option.id) : [undefined]
    for (const option of options) {
      const next = advanceStory(config, state, option, nodes)
      if (!next.error) exits.push(keyOf(next))
      queue.push(next)
    }
    if (queue.length - cursor > limit * 3) { cursor += 1; break }
  }
  // Detect concrete cycles even when entering their states through different branches.
  const marked = new Map<string, 'active' | 'finished'>()
  for (const key of transitions.keys()) {
    if (marked.has(key)) continue
    const stack = [{ key, cursor: 0 }]
    marked.set(key, 'active')
    while (stack.length) {
      const frame = stack[stack.length - 1]
      const next = transitions.get(frame.key)!.exits[frame.cursor++]
      if (next === undefined) {
        marked.set(frame.key, 'finished')
        stack.pop()
      } else if (marked.get(next) === 'active') {
        const id = transitions.get(next)!.id
        problems.set(id, '存在可无限往返的路径，回到了相同的节点和状态。')
      } else if (!marked.has(next) && transitions.has(next)) {
        marked.set(next, 'active')
        stack.push({ key: next, cursor: 0 })
      }
    }
  }
  return { reached, endings, problems, complete: cursor === queue.length }
}
