import type { QuizConfig } from '../engines/registry'
import { randomAnswers, scoreQuiz, type Answers } from '../scoring'
import { composeStoryFragments, storySlotLabels } from '../story-composer'
import { saveShareCard } from './share'
import { animateNumber, button, cover, finishScreen, image, initLiveOps, mountAnnouncement, node, previewCommands, readProduct, reportComplete, saveImageButton, screen, staggerElement, text, themeRuntime } from './shell'

const data = readProduct<QuizConfig>()
const product = { ...data.config, info: data.info, theme: data.theme }
let stage: 'intro' | 'start' | 'question' | 'result' = 'intro'
let navDirection: 'forward' | 'back' | 'none' = 'none'
let index = 0
let answers: Answers = Object.create(null)
let report: ReturnType<typeof scoreQuiz> | undefined
let detachFitListener: (() => void) | undefined
const { info, questions, dimensions, reportLabels } = product
themeRuntime(data)
initLiveOps(data, () => {
  if (stage !== 'question') render(false)
})

function show(next: typeof stage) {
  stage = next
  render(true)
}

function reset() {
  index = 0
  navDirection = 'none'
  answers = Object.create(null)
  report = undefined
  show('intro')
}

function finish(track = true) {
  navDirection = 'none'
  report = scoreQuiz(product, answers)
  if (track) reportComplete()
  show('result')
}

function landing(container: HTMLElement) {
  const layout = node('div', 'quiz-front')
  if (stage === 'intro') cover(layout, info.cover)
  const content = node('div', 'quiz-front-copy')
  text(content, 'h1', info.name || '未命名测试')
  if (stage === 'intro') {
    text(content, 'p', info.subtitle, 'subtitle')
    text(content, 'p', info.description, 'copy')
  } else {
    text(content, 'p', info.opening, 'subtitle')
    text(content, 'p', info.instructions, 'copy')
  }
  const meta = [`${questions.length} 道题`, info.duration, dimensions.length > 1 ? `${dimensions.length} 个维度` : ''].filter(Boolean).join(' · ')
  text(content, 'p', meta, 'meta')
  const actions = node('div', 'actions')
  const ready = questions.length > 0 && questions.every(question => question.options.length > 1) && product.results.length > 0
  if (stage === 'start') {
    const start = button('开始答题', () => { navDirection = 'forward'; show('question') })
    start.disabled = !ready
    actions.append(start, button('返回介绍', () => { navDirection = 'none'; show('intro') }, 'secondary'))
    if (!ready) text(content, 'p', '请先补全题目、选项和结果。', 'notice')
  } else actions.append(button('查看测试说明', () => { navDirection = 'none'; show('start') }))
  content.append(actions)
  text(content, 'p', info.disclaimer, 'notice')
  layout.append(content)
  container.append(layout)
}

function questionPage(container: HTMLElement) {
  const question = questions[index]
  const header = node('div', 'question-header scene-mist')
  const caption = node('div', 'question-progress')
  const position = node('p', '', `第 ${index + 1} / ${questions.length} 题`)
  position.id = 'question-position'
  const completed = node('p', 'meta')
  completed.setAttribute('role', 'status')
  const progress = node('progress')
  progress.max = questions.length
  progress.setAttribute('aria-label', '答题进度')
  function updateProgress() {
    const count = questions.filter(item => answers[item.id]).length
    const label = `已答 ${count} / ${questions.length}`
    progress.value = count
    progress.setAttribute('aria-valuetext', label)
    if (completed.textContent !== label) completed.textContent = label
  }
  caption.append(position, completed)
  const title = node('h1', '', question.title || '未命名题目')
  title.setAttribute('aria-describedby', position.id)
  header.append(caption, progress, title)
  text(header, 'p', question.description, 'copy')
  container.append(header)
  updateProgress()
  image(container, question.image, 'question-art')
  const fields = node('fieldset', 'options')
  fields.append(node('legend', 'sr-only', '选择一个答案'))
  const next = button(index === questions.length - 1 ? '提交并查看结果' : '下一题', () => {
    if (!answers[question.id]) return
    if (index === questions.length - 1) finish()
    else { index += 1; navDirection = 'forward'; show('question') }
  })
  next.disabled = !answers[question.id]
  question.options.forEach((option, optionIndex) => {
    const label = node('label', 'option')
    staggerElement(label, optionIndex)
    label.dataset.index = String.fromCharCode(65 + (optionIndex % 26))
    const radio = node('input')
    radio.type = 'radio'
    radio.name = 'answer'
    radio.checked = answers[question.id] === option.id
    radio.value = option.id
    radio.addEventListener('change', () => {
      answers[question.id] = option.id
      next.disabled = false
      updateProgress()
    })
    const body = node('span', 'option-content')
    image(body, option.image, 'option-art')
    text(body, 'span', option.text || `选项 ${optionIndex + 1}`)
    text(body, 'span', option.description, 'option-description')
    label.append(radio, body)
    fields.append(label)
  })
  container.append(fields)
  if (
    question.options.length >= 4 &&
    question.options.every(option => !option.description.trim() && !option.image.trim() && option.text.trim().length <= 24)
  ) {
    container.dataset.shortOptions = 'true'
  }
  const actions = node('div', 'actions split')
  actions.append(button(index > 0 ? '上一题' : '返回说明', () => {
    if (index > 0) { index -= 1; navDirection = 'back'; show('question') }
    else { navDirection = 'none'; show('start') }
  }, 'secondary'), next)
  container.append(actions)
}

function buildRadarSvg(dims: typeof dimensions, scores: Record<string, number>) {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('viewBox', '0 0 320 280')
  svg.setAttribute('role', 'img')
  svg.setAttribute('aria-label', '维度雷达图')
  svg.classList.add('radar-svg')
  const cx = 160
  const cy = 140
  const radius = 84
  const count = dims.length
  const point = (index: number, ratio: number) => {
    const angle = -Math.PI / 2 + (index * Math.PI * 2) / count
    return { x: cx + Math.cos(angle) * radius * ratio, y: cy + Math.sin(angle) * radius * ratio, angle }
  }
  const el = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, content?: string) => {
    const item = document.createElementNS(ns, tag)
    for (const [k, v] of Object.entries(attrs)) item.setAttribute(k, String(v))
    if (content !== undefined) item.textContent = content
    return item
  }
  for (const level of [0.33, 0.66, 1]) {
    const pts = dims.map((_, i) => { const p = point(i, level); return `${p.x.toFixed(1)},${p.y.toFixed(1)}` }).join(' ')
    svg.append(el('polygon', { points: pts, class: 'radar-grid' }))
  }
  dims.forEach((_, i) => {
    const p = point(i, 1)
    svg.append(el('line', { x1: cx, y1: cy, x2: p.x.toFixed(1), y2: p.y.toFixed(1), class: 'radar-axis' }))
  })
  const dataPoints = dims.map((dim, i) => {
    const value = Math.max(8, Math.min(100, Math.round(scores[dim.id] ?? 50)))
    return { ...point(i, value / 100), value, dim }
  })
  svg.append(el('polygon', {
    points: dataPoints.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' '),
    class: 'radar-area',
  }))
  dataPoints.forEach((p, i) => {
    svg.append(el('circle', { cx: p.x.toFixed(1), cy: p.y.toFixed(1), r: 3.6, class: 'radar-dot' }))
    const labelPos = point(i, 1.24)
    const cos = Math.cos(labelPos.angle)
    const anchor = Math.abs(cos) < 0.2 ? 'middle' : cos > 0 ? 'start' : 'end'
    const labelText = (p.dim.name || `维度${i + 1}`).slice(0, 8)
    svg.append(el('text', {
      x: labelPos.x.toFixed(1),
      y: (labelPos.y + 4).toFixed(1),
      'text-anchor': anchor,
      class: 'radar-label',
    }, `${labelText} ${p.value}%`))
  })
  return svg
}

function resultPage(container: HTMLElement) {
  const result = report?.result
  if (!report || !result) {
    text(container, 'h1', '暂无可展示的结果')
    container.append(button('返回介绍', reset))
    return
  }
  const activeReport = report
  const layout = node('header', 'quiz-front report-header scene-mist')
  cover(layout, result.image || info.cover)
  const summary = node('div', 'quiz-front-copy')
  text(summary, 'h1', result.name || '未命名结果')
  text(summary, 'p', result.subtitle, 'subtitle')
  const matchScore = activeReport.ratings[0].score.toFixed(1)
  const match = node('p', 'meta report-match', '匹配指数 ')
  const scoreStrong = node('strong', '', matchScore)
  match.append(scoreStrong, ' / 100')
  summary.append(match)
  animateNumber(scoreStrong, Number(matchScore), { digits: 1, duration: 520, delay: 100 })
  const matched = node('dl', 'details')
  for (const key of ['era', 'identity', 'occupation', 'traits'] as const) {
    if (reportLabels[key].trim() && result[key].trim()) matched.append(node('dt', '', reportLabels[key]), node('dd', '', result[key]))
  }
  if (matched.childElementCount) summary.append(matched)
  layout.append(summary)
  container.append(layout)

  if (dimensions.length > 0) {
    const spectrum = node('div', 'dimension-spectrum')
    spectrum.setAttribute('aria-label', '维度画像光谱')
    if (dimensions.length >= 3) {
      const radar = node('div', 'dimension-radar')
      radar.append(buildRadarSvg(dimensions, activeReport.scores))
      spectrum.append(radar)
    }
    const grid = node('div', 'dimension-list')
    dimensions.forEach((dim, dimIndex) => {
      const value = Math.round(activeReport.scores[dim.id] ?? 50)
      const row = node('div', 'dimension-item')
      staggerElement(row, dimIndex)
      const head = node('div', 'dimension-head')
      const scoreSpan = node('span', 'dimension-score', `${value}%`)
      head.append(node('span', 'dimension-name', dim.name), scoreSpan)
      const track = node('div', 'dimension-track')
      const fill = node('div', 'dimension-fill')
      fill.style.setProperty('--score', `${Math.max(4, Math.min(100, value))}%`)
      staggerElement(fill, dimIndex)
      track.append(fill)
      row.append(head, track)
      if (dim.description.trim()) text(row, 'p', dim.description, 'dimension-desc')
      grid.append(row)
      animateNumber(scoreSpan, value, { digits: 0, suffix: '%', duration: 500, delay: 220 + Math.min(240, dimIndex * 60) })
    })
    spectrum.append(grid)
    container.append(spectrum)
  }

  const narrative = node('div', 'report-narrative')
  let sectionIndex = 0
  for (const key of ['story', 'wish', 'mapping'] as const) {
    if (result[key].trim()) {
      const section = node('section')
      staggerElement(section, sectionIndex++)
      text(section, 'h2', reportLabels[key])
      text(section, 'p', result[key], 'copy')
      narrative.append(section)
    }
  }
  const composed = composeStoryFragments(product.storyComposer, activeReport, answers)
  if (composed.length > 0) {
    const section = node('section', 'composed-story')
    staggerElement(section, sectionIndex++)
    text(section, 'h2', product.storyComposer?.title.trim() || '专属故事拼接')
    const list = node('div', 'composed-story-list')
    composed.forEach(({ slot, fragment }) => {
      const item = node('article', 'composed-fragment')
      item.dataset.slot = slot
      item.append(node('h3', '', fragment.title.trim() || storySlotLabels[slot]))
      text(item, 'p', fragment.text, 'copy')
      list.append(item)
    })
    section.append(list)
    narrative.append(section)
  }
  const keywords = result.keywords.filter(word => word.trim())
  if (keywords.length) {
    const list = node('ul', 'keywords')
    keywords.forEach((word, wordIndex) => {
      const chip = node('li', '', word)
      staggerElement(chip, wordIndex)
      list.append(chip)
    })
    narrative.append(list)
  }
  if (narrative.childElementCount) container.append(narrative)
  const footer = node('footer', 'report-footer')
  text(footer, 'p', info.resultNote, 'copy')
  const actions = node('div', 'actions')
  const status = node('p', 'notice')
  const metrics = dimensions.slice(0, 4).map(dim => ({ label: dim.name, value: Math.round(activeReport.scores[dim.id] ?? 50) }))
  const save = saveImageButton('保存结果图片', () => saveShareCard(product, result, {
    engine: 'quiz',
    badge: `匹配度 ${matchScore}%`,
    metrics,
  }), status)
  actions.append(save, button('重新测试', reset, 'secondary'))
  footer.append(actions, status)
  text(footer, 'p', info.disclaimer || '匹配指数仅用于娱乐。', 'notice')
  container.append(footer)
  mountAnnouncement(container)
}

function fitViewportScreen(container: HTMLElement) {
  if (!window.innerHeight || !container.isConnected) return
  delete container.dataset.fit
  const overflows = () => document.documentElement.scrollHeight > window.innerHeight + 2
  if (overflows()) {
    container.dataset.fit = 'compact'
    if (overflows()) container.dataset.fit = 'tight'
  }
}

function render(moveFocus = false) {
  detachFitListener?.()
  detachFitListener = undefined
  const container = screen(`screen-quiz screen-${stage}${stage === 'start' ? ' scene-mist' : ''}`)
  if (stage === 'question' && navDirection !== 'none') container.dataset.nav = navDirection
  navDirection = 'none'
  if (stage === 'question') questionPage(container)
  else if (stage === 'result') resultPage(container)
  else landing(container)
  finishScreen(container, moveFocus)
  if (stage !== 'result') {
    fitViewportScreen(container)
    let rafId = window.requestAnimationFrame(() => fitViewportScreen(container))
    const onResize = () => {
      window.cancelAnimationFrame(rafId)
      rafId = window.requestAnimationFrame(() => fitViewportScreen(container))
    }
    const onImgLoad = () => fitViewportScreen(container)
    const imgs = Array.from(container.querySelectorAll('img'))
    imgs.forEach(img => img.addEventListener('load', onImgLoad, { once: true }))
    window.addEventListener('resize', onResize)
    detachFitListener = () => {
      window.cancelAnimationFrame(rafId)
      window.removeEventListener('resize', onResize)
      imgs.forEach(img => img.removeEventListener('load', onImgLoad))
    }
  }
}

previewCommands({ 'mpf:reset': reset, 'mpf:content': () => { navDirection = 'none'; show('start') }, 'mpf:choice': () => {
  if (questions.length) { index = 0; navDirection = 'none'; show('question') }
}, 'mpf:result': () => {
  if (product.results.length) { answers = randomAnswers(product); finish(false) }
} })
render()
