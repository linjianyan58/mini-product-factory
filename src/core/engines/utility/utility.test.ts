import { describe, expect, it } from 'vitest'
import { budgetProduct, bmiProduct } from '../../../data/templates/utility'
import { evaluateFormula, parseFormula, type Value } from './formula'
import { compileRules, computeUtility, initialInputs, readInput } from './run'
import { checkUtility } from './check'
import { newField } from './schema'

function compute(expression: string, values: Record<string, Value> = {}) {
  return evaluateFormula(parseFormula(expression), new Map(Object.entries(values)))
}
describe('实用工具表达式', () => {
  it('支持优先级、右结合幂、多步条件和短路', () => {
    expect(compute('2+3*4')).toBe(14)
    expect(compute('-2^2')).toBe(-4)
    expect(compute('2^3^2')).toBe(512)
    expect(compute('if(n == 0 || n < 0, 0, 100 / n)', { n: 0 })).toBe(0)
  })
  it('支持多选、日期和文本函数', () => {
    expect(compute('sum(picks) + count(picks) + len(name)', { picks: [2,4], name: '旅行' })).toBe(10)
    expect(compute('days(end, start)', { start: '2024-02-28', end: '2024-03-01' })).toBe(2)
  })
  it('拒绝非法字符、未知函数、非有限结果和除零', () => {
    expect(() => parseFormula('1; 2')).toThrow()
    expect(() => parseFormula('mystery(1)')).toThrow()
    expect(() => compute('1/0')).toThrow(/除以零/)
    expect(() => compute('2^1000')).toThrow(/超出/)
    expect(() => compute('x + 1', { x: null })).toThrow(/有效数值/)
  })
  it('拒绝无效输入及区间外数字', () => {
    const field = { ...newField(), min: 1, max: 10 }
    expect(() => readInput(field, '')).toThrow(/必填/)
    expect(() => readInput(field, 'text')).toThrow(/数字/)
    expect(() => readInput(field, '0')).toThrow(/至少/)
  })
  it('自动排序多步骤并检查未知或循环引用', () => {
    const { config } = budgetProduct()
    config.formulas.reverse()
    expect(computeUtility(config, initialInputs(config)).value).toBe(550)
    config.formulas[1].expression = 'left'
    expect(() => compileRules(config)).toThrow(/循环/)
    config.formulas[1].expression = 'does_not_exist'
    expect(() => compileRules(config)).toThrow(/未知/)
  })
  it('完整工具模板通过检查，结果按区间分级', () => {
    const budget = budgetProduct()
    expect(checkUtility(budget.config)).toEqual([])
    expect(checkUtility(bmiProduct().config)).toEqual([])
    expect(computeUtility(budget.config, { ...initialInputs(budget.config), target: '1950' }).category?.id).toBe('room')
    expect(computeUtility(budget.config, { ...initialInputs(budget.config), target: '1949' }).category?.id).toBe('over')
    budget.config.output.categories[1].min = -1
    expect(checkUtility(budget.config).some(issue => /重叠/.test(issue.message))).toBe(true)
  })
  it('静态除零阻止发布，依赖输入的算术错误由边界检查提示', () => {
    const { config } = budgetProduct()
    config.formulas[0].expression = '1/0'
    expect(checkUtility(config).find(issue => /除以零/.test(issue.message))?.level).toBe('error')
    config.formulas[0].expression = 'target/nights'
    expect(checkUtility(config).find(issue => /除以零/.test(issue.message))?.level).toBe('warning')
  })
})
