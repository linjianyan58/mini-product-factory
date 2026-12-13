import customRuntime from '../../runtime/custom.entry.generated.js?raw'
import { defineEngine } from '../definition'
import { checkCustom, detectCustomPages } from './check'
import { customCategoryNames, newCustom, customSchema } from './schema'

export const custom = defineEngine({
  name: '空白模板',
  description: '直接粘贴或上传单文件 HTML，复用 QA、导出、卖家 ZIP、营销截图与统计/联机能力。',
  version: 1,
  schema: customSchema,
  defaults: newCustom,
  validate: checkCustom,
  images: () => [],
  summary: config => {
    const kb = Math.max(1, Math.round(new TextEncoder().encode(config.html || '').length / 1024))
    const pages = detectCustomPages(config.html || '')
    const marked = [pages.start && 'start', pages.play && 'play', pages.result && 'result', pages.rules && 'rules'].filter(Boolean).length
    return `${customCategoryNames[config.category]} · ${kb} KB · ${marked} 个页面标记`
  },
  runtime: customRuntime,
  styles: '',
})
