import type { StoryConfig } from '../engines/story/schema'
import type { StoryState } from '../engines/story/run'
import { advanceStory, exploreStory, mapNodes, startStory } from '../engines/story/run'
import { button, computeStatDeltas, cover, finishScreen, initLiveOps, mountAnnouncement, node, previewCommands, readProduct, reportComplete, saveImageButton, screen, staggerElement, text, themeRuntime } from './shell'
import { saveShareCard } from './share'

const product = readProduct<StoryConfig>()
const { info, config } = product
const nodes = mapNodes(config)
let state: StoryState
let activeStage: 'intro' | 'node' = 'intro'
themeRuntime(product)
initLiveOps(product, () => {
  if (activeStage === 'intro') intro(false)
})

function intro(moveFocus = true) {
  activeStage = 'intro'
  const page = screen('screen-intro')
  cover(page, info.cover)
  text(page, 'h1', info.name || '互动剧情')
  text(page, 'p', info.subtitle, 'subtitle')
  text(page, 'p', info.description, 'copy')
  text(page, 'p', info.opening, 'copy')
  text(page, 'p', info.instructions, 'copy')
  text(page, 'p', info.duration, 'meta')
  const actions = node('div', 'actions')
  const start = button('进入剧情', () => show(startStory(config)))
  start.disabled = !nodes.has(config.startId)
  actions.append(start)
  page.append(actions)
  finishScreen(page, moveFocus)
}

function show(next: StoryState, prevValues?: Record<string, number>, track = true) {
  activeStage = 'node'
  state = next
  const current = nodes.get(state.id)
  const isEnding = current?.type === 'ending' && !state.error
  if (isEnding && track) reportComplete()
  const page = screen(isEnding ? 'screen-result screen-ending scene-mist' : 'screen-story scene-mist')
  if (state.error || !current) {
    text(page, 'h1', '剧情暂停')
    text(page, 'p', state.error || '节点不可用。', 'notice')
    page.append(button('重新开始', intro, 'secondary'))
    finishScreen(page)
    return
  }

  const deltas = computeStatDeltas(prevValues, state.values)

  if (!isEnding && config.variables.length > 0) {
    const hud = node('div', 'story-hud')
    hud.setAttribute('aria-label', '当前状态')
    for (const variable of config.variables) {
      const chip = node('span', 'story-stat')
      chip.append(node('span', 'story-stat-name', variable.name), node('strong', 'story-stat-value', String(state.values[variable.id] ?? variable.initial)))
      const diff = deltas[variable.id]
      if (diff) {
        chip.dataset.delta = diff > 0 ? 'up' : 'down'
        const deltaTag = node('span', 'story-stat-delta', diff > 0 ? `+${diff}` : String(diff))
        deltaTag.setAttribute('aria-hidden', 'true')
        chip.append(deltaTag)
      }
      hud.append(chip)
    }
    page.append(hud)
  }

  cover(page, current.image || (isEnding ? info.cover : ''))
  if (isEnding) text(page, 'p', '剧情结局', 'meta story-ending-tag')
  text(page, 'h1', current.name || '未命名节点')
  text(page, 'p', current.text, 'copy story-prose')
  if (isEnding && config.variables.length) {
    const values = node('dl', 'details')
    for (const variable of config.variables) values.append(node('dt', '', variable.name), node('dd', '', String(state.values[variable.id])))
    page.append(values)
  }
  const actions = node('div', current.type === 'choice' ? 'actions story-choices' : 'actions')
  if (isEnding) {
    text(page, 'p', info.resultNote, 'copy')
    text(page, 'p', info.disclaimer, 'notice')
    const status = node('p', 'notice')
    const metrics = config.variables.slice(0, 4).map(v => ({ label: v.name, text: String(state.values[v.id]) }))
    const keywords = config.variables.slice(4).map(v => `${v.name} ${state.values[v.id]}`)
    const save = saveImageButton('保存结局图片', () =>
      saveShareCard(product, { name: current.name, subtitle: '', image: current.image, keywords }, {
        engine: 'story',
        badge: '达成结局',
        summary: current.text,
        metrics,
      }), status)
    actions.append(save, button('重新开始', intro, 'secondary'))
    page.append(actions, status)
    mountAnnouncement(page)
  } else if (current.type === 'choice') {
    current.options.forEach((option, idx) => {
      const control = button(option.label || '未命名行动', () => show(advanceStory(config, state, option.id, nodes), state.values), 'secondary story-choice-btn')
      staggerElement(control, idx)
      control.dataset.index = String.fromCharCode(65 + (idx % 26))
      text(control, 'span', option.description, 'option-description')
      actions.append(control)
    })
    page.append(actions)
  } else {
    actions.append(button('继续剧情', () => show(advanceStory(config, state, undefined, nodes), state.values)))
    page.append(actions)
  }
  finishScreen(page)
}

previewCommands({
  'mpf:reset': intro,
  'mpf:content': () => show(startStory(config)),
  'mpf:choice': () => {
    const first = config.nodes.find(node => node.type === 'choice')
    if (first) { const initial = startStory(config); show({ id: first.id, values: initial.values, path: [first.id] }) }
    else show(startStory(config))
  },
  'mpf:result': () => {
    const inspected = exploreStory(config, 1024)
    const ending = inspected.endings.values().next().value
    if (ending) show(ending, undefined, false)
    else show({ ...startStory(config), error: '未找到可到达的结局。' }, undefined, false)
  },
})
intro(false)
