import { defineEngine } from '../definition'
import { checkUtility } from './check'
import { newUtility, utilitySchema } from './schema'
import runtime from '../../runtime/utility.entry.generated.js?raw'
import styles from '../../runtime/utility.css?raw'

export const utility = defineEngine({
  name: '实用工具', description: '组合输入、公式和分级结果，制作离线计算工具。', version: 1,
  schema: utilitySchema, defaults: newUtility,
  validate: ({ config }) => checkUtility(config), images: () => [],
  summary: config => `${config.fields.length} 个输入 · ${config.formulas.length} 条规则`,
  runtime, styles,
})
