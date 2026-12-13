import { z } from 'zod'

export const fieldKinds = ['text','number','single','multi','range','date','switch'] as const
export const fieldNames = { text: '文本', number: '数字', single: '单选', multi: '多选', range: '滑块', date: '日期', switch: '开关' }
export const identifierPattern = /^[a-zA-Z_][a-zA-Z_0-9]{0,59}$/
const key = z.string().regex(identifierPattern).refine(value => !Object.hasOwn(Object.prototype, value))
const real = z.number().finite().min(-1e12).max(1e12)
const optionalNumber = real.nullable()
const str = z.string()
export const utilitySchema = z.object({
  fields: z.array(z.object({
    id: key, label: str, description: str, kind: z.enum(fieldKinds), required: z.boolean(),
    unit: str, placeholder: str, defaultValue: str, min: optionalNumber, max: optionalNumber, step: real.positive(),
    options: z.array(z.object({ id: key, label: str, value: real })).max(60),
  })).max(50),
  formulas: z.array(z.object({ id: key, label: str, expression: str.max(512) })).max(50),
  output: z.object({
    title: str, value: str, unit: str, digits: z.number().int().min(0).max(8), description: str, advice: str,
    live: z.boolean().default(false),
    chart: z.object({ enabled: z.boolean(), min: real, max: real }),
    categories: z.array(z.object({ id: key, label: str, min: optionalNumber, max: optionalNumber, description: str,
      color: str.regex(/^#[0-9a-f]{6}$/i), advice: str })).max(50),
  }),
})
export type UtilityConfig = z.infer<typeof utilitySchema>
export type UtilityField = UtilityConfig['fields'][number]
export type UtilityRule = UtilityConfig['formulas'][number]
export type Category = UtilityConfig['output']['categories'][number]
export type RawInputs = Record<string,string | string[] | boolean>

export function newUtility(): UtilityConfig {
  return { fields: [], formulas: [], output: { title: '计算结果', value: '', unit: '', description: '', advice: '', digits: 2,
    live: false, chart: { enabled: false, min: 0, max: 100 }, categories: [] } }
}
export const utilityKey = (prefix: string) => prefix + '_' + crypto.randomUUID().slice(0, 8)
export function newField(kind: UtilityField['kind'] = 'number'): UtilityField {
  return { id: utilityKey('input'), label: '', description: '', kind, required: true, unit: '', placeholder: '',
    defaultValue: '', min: null, max: null, step: 1, options: [] }
}
