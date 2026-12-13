import type { Issue } from '../../validation'
import { evaluateFormula, references } from './formula'
import { compileRules, computeUtility, initialInputs, previewInputs, readInput } from './run'
import type { UtilityConfig } from './schema'

export function checkUtility(config: UtilityConfig): Issue[] {
  const issues: Issue[] = []
  const add = (section: string, message: string, target?: string, level: Issue['level'] = 'error') => issues.push({ section, message, target, level })
  const initial = initialInputs(config)
  if (!config.fields.length) add('utility-fields', '至少配置一个输入字段。')
  for (const field of config.fields) {
    if (!field.label.trim()) add('utility-fields', '请填写输入字段名称。', field.id)
    const scalar = field.kind === 'number' || field.kind === 'range'
    if (scalar && field.min !== null && field.max !== null && field.min > field.max) add('utility-fields', `「${field.label}」最小值大于最大值。`, field.id)
    if (field.kind === 'range' && (field.min === null || field.max === null || field.min >= field.max)) add('utility-fields', '滑块需要有效且不同的最小值与最大值。', field.id)
    if (field.kind === 'single' || field.kind === 'multi') {
      if (field.options.length < 2 || field.options.some(option => !option.label.trim()) ||
          new Set(field.options.map(option => option.id)).size !== field.options.length) add('utility-fields', '选项字段至少需要两个名称有效、ID 不重复的选项。', field.id)
    }
    if (field.kind === 'switch' && field.defaultValue && !['true','false'].includes(field.defaultValue)) add('utility-fields', '开关默认值必须是 true 或 false。', field.id)
    if (field.defaultValue || field.kind === 'range') {
      try { readInput(field, initial[field.id]) }
      catch (error) { add('utility-fields', `「${field.label}」默认值：${(error as Error).message}`, field.id) }
    }
  }
  let rules
  try { rules = compileRules(config) }
  catch (error) {
    const message = (error as Error).message
    add(message.startsWith('请选择结果') ? 'utility-output' : 'utility-rules', message, config.formulas.find(rule => message.startsWith(rule.id + '：'))?.id)
  }
  const { output } = config
  if (!output.title.trim()) add('utility-output', '请填写结果标题。')
  if (output.chart.enabled && output.chart.min >= output.chart.max) add('utility-output', '图表上限必须大于下限。')
  const categories = [...output.categories].sort((a,b) => (a.min ?? -Infinity) - (b.min ?? -Infinity))
  if (new Set(categories.map(item => item.id)).size !== categories.length) add('utility-output', '结果分类 ID 重复。')
  for (const [index, item] of categories.entries()) {
    if (!item.label.trim()) add('utility-output', '请填写分类等级名称。', item.id)
    if (item.min !== null && item.max !== null && item.min >= item.max) add('utility-output', '分类上限必须大于下限。', item.id)
    if (index > 0 && (categories[index-1].max ?? Infinity) > (item.min ?? -Infinity)) add('utility-output', '结果分类区间重叠。', item.id)
  }
  if (categories.length && (categories[0].min !== null || categories[categories.length - 1].max !== null ||
    categories.some((item, index) => index > 0 && (item.min ?? -Infinity) > (categories[index - 1].max ?? Infinity)))) {
    add('utility-output', '分类未覆盖全部数值，未分类时会显示基础结果。', undefined, 'warning')
  }
  if (!rules || issues.some(issue => issue.level === 'error')) return issues
  for (const [id, expression] of rules) {
    if (references(expression).length) continue
    try { evaluateFormula(expression, new Map()) }
    catch (error) { add('utility-rules', `${id}：${(error as Error).message}`, id) }
  }
  if (issues.some(issue => issue.level === 'error')) return issues
  const baseline = previewInputs(config)
  const samples = [baseline]
  for (const field of config.fields) {
    if (field.kind !== 'number' && field.kind !== 'range') continue
    const points = [field.min, field.max, 0].filter((value): value is number => value !== null &&
      (field.min === null || value >= field.min) && (field.max === null || value <= field.max))
    for (const point of points) samples.push({ ...baseline, [field.id]: String(point) })
  }
  const found = new Set<string>()
  for (const input of samples.slice(0, 80)) {
    try { computeUtility(config, input, rules) }
    catch (error) {
      const message = (error as Error).message
      if (!found.has(message)) add('utility-rules', `示例或边界输入：${message}`, undefined, 'warning')
      found.add(message)
    }
    if (found.size >= 4) break
  }
  return issues
}
