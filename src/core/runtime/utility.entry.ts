import type { RawInputs, UtilityConfig, UtilityField } from '../engines/utility/schema'
import { computeUtility, initialInputs, previewInputs, UtilityInputError } from '../engines/utility/run'
import { animateNumber, button, finishScreen, focusHeading, image, initLiveOps, mountAnnouncement, node, previewCommands, readProduct, reportComplete, saveImageButton, screen, staggerElement, text, themeRuntime } from './shell'
import { saveShareCard } from './share'

const product = readProduct<UtilityConfig>()
const { info, config } = product
themeRuntime(product)
initLiveOps(product)

function control(field: UtilityField, raw: RawInputs[string], set: (value: RawInputs[string]) => void, index: number) {
  const wrapper = node('div', 'utility-field-wrap')
  const inputs: HTMLInputElement[] = []
  const hint = node('p', 'notice utility-hint', field.description)
  hint.id = `utility-hint-${index}`
  const error = node('p', 'utility-field-error')
  error.id = `utility-error-${index}`
  const description = field.description.trim() ? [hint.id] : []
  function setError(message: string) {
    error.textContent = message
    for (const input of inputs) {
      if (message) input.setAttribute('aria-invalid', 'true')
      else input.removeAttribute('aria-invalid')
      const references = message ? [...description, error.id] : description
      if (references.length) input.setAttribute('aria-describedby', references.join(' '))
      else input.removeAttribute('aria-describedby')
    }
  }

  function update(value: RawInputs[string]) {
    if (error.textContent) setError('')
    set(value)
  }

  if (field.kind === 'single' || field.kind === 'multi') {
    const group = node('fieldset', 'utility-choice')
    group.append(node('legend', '', field.label + (field.required ? ' *' : '')))
    for (const option of field.options) {
      const label = node('label', 'option')
      const input = node('input')
      inputs.push(input)
      input.type = field.kind === 'single' ? 'radio' : 'checkbox'
      input.name = field.id
      input.value = option.id
      input.checked = Array.isArray(raw) ? raw.includes(option.id) : raw === option.id
      input.addEventListener('change', () => update(field.kind === 'single' ? option.id :
        inputs.filter(item => item.checked).map(item => item.value)))
      label.append(input, node('span', '', option.label))
      group.append(label)
    }
    wrapper.append(group)
  } else {
    const label = node('label', 'utility-field')
    label.append(node('span', 'utility-label', field.label + (field.unit ? `（${field.unit}）` : '') + (field.required && field.kind !== 'switch' ? ' *' : '')))
    const input = node('input')
    inputs.push(input)
    input.name = field.id
    input.type = field.kind === 'switch' ? 'checkbox' : field.kind
    if (field.kind === 'number') input.inputMode = 'decimal'
    input.placeholder = field.placeholder
    if (field.min !== null) input.min = String(field.min)
    if (field.max !== null) input.max = String(field.max)
    input.step = field.kind === 'range' ? String(field.step) : 'any'
    input.required = field.required && field.kind !== 'switch'
    if (field.kind === 'switch') input.checked = raw === true
    else input.value = typeof raw === 'string' ? raw : ''
    if (field.kind === 'range') set(input.value)
    label.append(input)
    const rangeValue = field.kind === 'range' ? node('span', 'utility-value', input.value) : undefined
    let rangeTimer: number | undefined
    if (rangeValue) {
      rangeValue.setAttribute('aria-hidden', 'true')
      label.append(rangeValue)
    }
    input.addEventListener('input', () => {
      update(field.kind === 'switch' ? input.checked : input.value)
      if (rangeValue) {
        rangeValue.textContent = input.value
        rangeValue.dataset.active = 'true'
        if (rangeTimer) window.clearTimeout(rangeTimer)
        rangeTimer = window.setTimeout(() => { delete rangeValue.dataset.active }, 240)
      }
    })
    wrapper.append(label)
  }
  if (description.length) wrapper.append(hint)
  wrapper.append(error)
  setError('')
  return { wrapper, setError, focus: () => (inputs.find(input => input.checked) ?? inputs[0])?.focus() }
}

function buildUtilityBarSvg(items: Array<{ label: string; value: number; text: string }>) {
  const ns = 'http://www.w3.org/2000/svg'
  const rowH = 34
  const padY = 10
  const width = 360
  const height = padY * 2 + items.length * rowH
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`)
  svg.setAttribute('role', 'img')
  svg.setAttribute('aria-label', '指标拆解对比图')
  svg.classList.add('utility-chart-svg')
  const el = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, content?: string) => {
    const item = document.createElementNS(ns, tag)
    for (const [k, v] of Object.entries(attrs)) item.setAttribute(k, String(v))
    if (content !== undefined) item.textContent = content
    return item
  }
  const maxAbs = Math.max(1, ...items.map(item => Math.abs(item.value)))
  const barX = 112
  const barMaxW = 166
  items.forEach((item, i) => {
    const y = padY + i * rowH
    const ratio = Math.min(1, Math.abs(item.value) / maxAbs)
    const barW = Math.max(4, ratio * barMaxW)
    svg.append(el('text', { x: 0, y: y + 17, class: 'utility-bar-label' }, item.label.slice(0, 9)))
    svg.append(el('rect', { x: barX, y: y + 6, width: barMaxW, height: 14, rx: 4, class: 'utility-bar-track' }))
    svg.append(el('rect', { x: barX, y: y + 6, width: barW.toFixed(1), height: 14, rx: 4, class: 'utility-bar-fill' }))
    svg.append(el('text', { x: width, y: y + 17, 'text-anchor': 'end', class: 'utility-bar-val' }, item.text))
  })
  return svg
}

function render(values = initialInputs(config), simulate = false, moveFocus = false, skipAutoCalc = false) {
  const page = screen('screen-utility')
  image(page, info.cover, 'cover')
  text(page, 'h1', info.name || '实用工具')
  text(page, 'p', info.subtitle, 'subtitle')
  text(page, 'p', info.description, 'copy')
  text(page, 'p', info.instructions || info.opening, 'copy')
  const form = node('form', 'utility-form')
  form.noValidate = true
  form.autocomplete = 'off'
  const feedback = node('p', 'utility-feedback')
  feedback.setAttribute('role', 'status')
  const outcome = node('div', 'utility-outcome')
  let live = Boolean(config.output.live)
  const fields = new Map(config.fields.map((field, index) => {
    const entry = control(field, values[field.id], value => {
      values[field.id] = value
      if (live) {
        calculate(false, true)
      } else if (outcome.dataset.state === 'ready') {
        outcome.dataset.state = 'stale'
        feedback.textContent = '输入已修改。请重新计算以更新结果。'
      }
    }, index)
    form.append(entry.wrapper)
    return [field.id, entry] as const
  }))
  const liveRow = node('label', 'utility-live-toggle')
  const liveBox = node('input')
  liveBox.type = 'checkbox'
  liveBox.checked = live
  liveBox.addEventListener('change', () => {
    live = liveBox.checked
    if (live) calculate(false, true)
  })
  liveRow.append(liveBox, node('span', '', '实时计算（修改输入后立即更新结果）'))
  const actions = node('div', 'actions')
  const submit = node('button', 'primary', '计算结果')
  submit.type = 'submit'
  submit.disabled = config.fields.length === 0
  actions.append(submit, button('重置输入', () => render(initialInputs(config), false, true, true), 'secondary'))

  function calculate(moveToOutcome: boolean, silent = false) {
    outcome.replaceChildren()
    delete outcome.dataset.state
    feedback.textContent = ''
    fields.forEach(entry => entry.setError(''))
    try {
      const { value, values: computedMap, category } = computeUtility(config, values)
      const { output } = config
      const number = value.toFixed(output.digits)
      const formatted = number + (output.unit ? ' ' + output.unit : '')
      const title = node('h2', '', output.title || '计算结果')
      const total = node('p', 'utility-total')
      total.id = 'utility-total'
      const numberNode = node('span', 'utility-number', number)
      total.append(numberNode)
      title.setAttribute('aria-describedby', total.id)
      if (output.unit) total.append(' ', node('span', 'utility-unit', output.unit))
      outcome.append(title, total)
      if (!silent) animateNumber(numberNode, Number(number), { digits: output.digits, duration: 520, delay: 60 })
      if (category) {
        const grade = node('p', 'utility-grade', category.label)
        grade.id = 'utility-grade'
        title.setAttribute('aria-describedby', `${total.id} ${grade.id}`)
        grade.style.setProperty('--grade', category.color)
        outcome.append(grade)
      }
      if (output.chart.enabled && output.chart.max > output.chart.min) {
        const range = node('div', 'utility-range')
        const meter = node('meter', 'utility-meter')
        meter.min = output.chart.min
        meter.max = output.chart.max
        meter.value = Math.max(meter.min, Math.min(meter.max, value))
        meter.setAttribute('aria-label', title.textContent + '范围图')
        const limits = node('div', 'utility-limits meta')
        limits.setAttribute('aria-hidden', 'true')
        limits.append(node('span', '', String(meter.min)), node('span', '', String(meter.max)))
        range.append(meter, limits)
        outcome.append(range)
      }

      const subFormulas = config.formulas.filter(f => f.id !== output.value && typeof computedMap.get(f.id) === 'number' && Number.isFinite(computedMap.get(f.id) as number))
      if (subFormulas.length > 0) {
        const breakdown = node('dl', 'utility-breakdown')
        const chartItems: Array<{ label: string; value: number; text: string }> = []
        subFormulas.forEach((item, statIndex) => {
          const val = computedMap.get(item.id) as number
          const textVal = Number.isInteger(val) ? String(val) : val.toFixed(Math.max(1, output.digits))
          chartItems.push({ label: item.label || item.id, value: val, text: textVal })
          const cell = node('div', 'utility-stat')
          staggerElement(cell, statIndex)
          cell.append(
            node('dt', '', item.label || item.id),
            node('dd', '', textVal),
          )
          breakdown.append(cell)
        })
        outcome.append(breakdown)
        if (chartItems.length >= 2) {
          const chartWrap = node('div', 'utility-chart')
          chartWrap.append(buildUtilityBarSvg(chartItems.slice(0, 8)))
          outcome.append(chartWrap)
        }
      }

      text(outcome, 'p', category?.description || output.description, 'copy')
      text(outcome, 'p', category?.advice || output.advice, 'copy')
      text(outcome, 'p', info.resultNote, 'notice')
      const tools = node('div', 'actions')
      const status = node('p', 'notice')
      const metrics = subFormulas.slice(0, 4).map(f => {
        const val = computedMap.get(f.id) as number
        return { label: f.label || f.id, text: Number.isInteger(val) ? String(val) : val.toFixed(Math.max(1, output.digits)) }
      })
      const summary = [category?.description || output.description, category?.advice || output.advice]
        .map(item => item.trim()).filter(Boolean).join(' ')
      tools.append(saveImageButton('保存结果图片', () =>
        saveShareCard(product, { name: formatted, subtitle: category ? output.title : info.subtitle, image: '', keywords: [] }, {
          engine: 'utility',
          badge: category?.label || output.title,
          summary,
          metrics,
        }),
      status, 'secondary'))
      outcome.append(tools, status)
      mountAnnouncement(outcome)
      outcome.dataset.state = 'ready'
      if (!silent && !simulate) reportComplete()
      if (moveToOutcome) {
        outcome.scrollIntoView({ block: 'nearest' })
        focusHeading(title)
      }
    } catch (error) {
      if (silent) {
        feedback.textContent = '请补全有效数值以实时更新结果。'
        return
      }
      const field = error instanceof UtilityInputError ? fields.get(error.fieldId) : undefined
      if (field && error instanceof UtilityInputError) {
        field.setError(error.detail)
        if (moveToOutcome) field.focus()
        return
      }
      const failure = node('p', 'utility-error', (error as Error).message)
      outcome.append(failure)
      if (moveToOutcome) focusHeading(failure)
    }
  }
  form.addEventListener('submit', event => { event.preventDefault(); calculate(true, false) })
  form.append(liveRow, actions, feedback)
  page.append(form, outcome)
  text(page, 'p', info.disclaimer, 'notice')
  if (simulate || (live && !skipAutoCalc && config.fields.length > 0)) calculate(false, !simulate)
  finishScreen(page, moveFocus)
}

previewCommands({ 'mpf:reset': () => render(), 'mpf:content': () => render(), 'mpf:choice': () => render(),
  'mpf:result': () => render(previewInputs(config), true) })
render()
