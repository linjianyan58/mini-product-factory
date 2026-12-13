import { evaluateFormula, numeric, parseFormula, references, type Expression, type Value } from './formula'
import type { RawInputs, UtilityConfig, UtilityField } from './schema'

export function initialInputs(config: UtilityConfig): RawInputs {
  return Object.fromEntries(config.fields.map(field => [field.id, field.kind === 'multi' ? field.defaultValue.split(',').map(value => value.trim()).filter(Boolean) :
    field.kind === 'switch' ? field.defaultValue === 'true' : field.defaultValue || (field.kind === 'range' ? String(field.min ?? 0) : '')]))
}

export function readInput(field: UtilityField, raw: RawInputs[string] | undefined): Value {
  if (field.kind === 'switch') {
    if (typeof raw !== 'boolean') throw new Error('开关值无效。')
    return raw
  }
  if (field.kind === 'multi') {
    if (!Array.isArray(raw) || raw.some(value => !field.options.some(option => option.id === value))) throw new Error('含有无效选项。')
    const scores = field.options.filter(option => raw.includes(option.id)).map(option => option.value)
    if (field.required && !scores.length) throw new Error('请至少选择一项。')
    return scores
  }
  if (typeof raw !== 'string' || !raw.trim()) {
    if (field.required) throw new Error('此项必填。')
    return null
  }
  if (field.kind === 'single') {
    const option = field.options.find(item => item.id === raw)
    if (!option) throw new Error('选项无效。')
    return option.value
  }
  if (field.kind === 'date') {
    const value = new Date(raw + 'T00:00:00Z')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(raw) || !Number.isFinite(value.getTime()) || value.toISOString().slice(0,10) !== raw) throw new Error('请输入有效日期。')
    return raw
  }
  if (field.kind === 'text') return raw
  const value = Number(raw)
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(raw.trim()) || !Number.isFinite(value) || Math.abs(value) > 1e12) throw new Error('请输入有效数字。')
  if (field.min !== null && value < field.min) throw new Error(`至少为 ${field.min}。`)
  if (field.max !== null && value > field.max) throw new Error(`至多为 ${field.max}。`)
  return value
}

export function compileRules(config: UtilityConfig) {
  const fields = new Set(config.fields.map(field => field.id))
  if (fields.size !== config.fields.length) throw new Error('输入字段 ID 重复。')
  const rules = new Map<string, Expression>()
  for (const formula of config.formulas) {
    if (fields.has(formula.id) || rules.has(formula.id)) throw new Error(`变量 ID 重复：${formula.id}`)
    try { rules.set(formula.id, parseFormula(formula.expression)) }
    catch (error) { throw new Error(`${formula.id}：${(error as Error).message}`) }
  }
  const ordered: [string, Expression][] = []
  const done = new Set<string>()
  const visiting = new Set<string>()
  function visit(id: string) {
    if (done.has(id) || fields.has(id)) return
    if (visiting.has(id)) throw new Error(`计算规则存在循环引用：${id}`)
    const tree = rules.get(id)
    if (!tree) throw new Error(`未知变量：${id}`)
    visiting.add(id)
    references(tree).forEach(visit)
    visiting.delete(id)
    done.add(id)
    ordered.push([id, tree])
  }
  rules.forEach((_, id) => visit(id))
  if (!rules.has(config.output.value) && !fields.has(config.output.value)) throw new Error('请选择结果使用的计算值。')
  return ordered
}

export class UtilityInputError extends Error {
  readonly fieldId: string

  constructor(field: UtilityField, readonly detail: string) {
    super(`${field.label || field.id}：${detail}`)
    this.fieldId = field.id
  }
}

export function computeUtility(config: UtilityConfig, inputs: RawInputs, rules = compileRules(config)) {
  const values = new Map<string, Value>()
  for (const field of config.fields) {
    try { values.set(field.id, readInput(field, inputs[field.id])) }
    catch (error) { throw new UtilityInputError(field, (error as Error).message) }
  }
  for (const [id, tree] of rules) {
    try { values.set(id, evaluateFormula(tree, values)) }
    catch (error) { throw new Error(`${id}：${(error as Error).message}`) }
  }
  const value = numeric(values.get(config.output.value) ?? null)
  const category = config.output.categories.find(item => (item.min === null || value >= item.min) && (item.max === null || value < item.max))
  return { value, values, category }
}

export function previewInputs(config: UtilityConfig): RawInputs {
  const initial = initialInputs(config)
  for (const field of config.fields) {
    if (field.defaultValue) continue
    if (field.kind === 'text') initial[field.id] = '示例'
    if (field.kind === 'date') initial[field.id] = '2026-01-01'
    if (field.kind === 'single') initial[field.id] = field.options[0]?.id ?? ''
    if (field.kind === 'multi') initial[field.id] = field.options[0] ? [field.options[0].id] : []
    if (field.kind === 'number' || field.kind === 'range') initial[field.id] = String(Math.max(field.min ?? -1e12, Math.min(1, field.max ?? 1e12)))
  }
  return initial
}
