import type { Project } from '../core/project'
import { metricFields, metricSchema, recordId, type Metric, type MetricField } from './model'

export const metricNames: Record<MetricField,string> = {
  impressions:'曝光量', reads:'阅读量', likes:'点赞量', saves:'收藏量', comments:'评论量',
  shares:'分享量', inquiries:'咨询量', orders:'订单量', revenue:'销售额', refunds:'退款量',
}
export const csvFields = ['productId','channel','date',...metricFields] as const
export type CsvField = typeof csvFields[number]
export const csvNames: Record<CsvField,string> = { productId:'产品',channel:'销售渠道',date:'统计日期',...metricNames }
export type Mapping = Partial<Record<CsvField,number>>
type Row = Record<CsvField,string>
type Preview = { row:number; metric?:Metric; error?:string; duplicate?:boolean }

export function parseCsv(source: string) {
  const text = source.replace(/^\uFEFF/,'')
  const rows: string[][] = []
  let row: string[] = []
  let entry = ''
  let quote = false
  let afterQuote = false
  const field = () => { row.push(entry); entry=''; afterQuote=false }
  const line = () => { field(); if (row.some(cell => cell.trim())) rows.push(row); row=[] }
  for (let index=0;index<text.length;index++) {
    const char = text[index]
    if (quote) {
      if (char !== '"') entry += char
      else if (text[index+1] === '"') { entry += '"';index++ }
      else { quote=false;afterQuote=true }
    } else if (char === ',') field()
    else if (char === '\n' || char === '\r') {
      line()
      if (char === '\r' && text[index+1] === '\n') index++
    } else if (afterQuote) throw new Error(`第 ${rows.length+1} 条记录的结束引号后应是逗号或换行。`)
    else if (char === '"') {
      if (entry) throw new Error(`第 ${rows.length+1} 条记录的引号位置不正确。`)
      quote=true
    } else entry+=char
  }
  if (quote) throw new Error('CSV 有未闭合的引号。')
  line()
  const [headers,...data] = rows
  if (!headers?.length || !data.length) throw new Error('CSV 至少需要表头和一条数据。')
  if (data.length > 10_000) throw new Error('单次最多导入 10,000 条，请拆分文件。')
  return { headers:headers.map(item => item.trim()),data }
}

const normalized = (value: string) => value.normalize('NFKC').trim().toLowerCase()
export function autoMapping(headers: string[]): Mapping {
  const mapping: Mapping = {}
  for (const field of csvFields) {
    const aliases = [field,csvNames[field],...(field === 'productId' ? ['product','产品名称','产品ID'] : []),
      ...(field === 'channel' ? ['渠道'] : []), ...(field === 'date' ? ['日期'] : [])].map(normalized)
    const index = headers.findIndex(header => aliases.includes(normalized(header)))
    if (index >= 0) mapping[field] = index
  }
  return mapping
}
export function newMetric(input: Row): Metric {
  const values: Metric['values'] = {}
  for (const key of metricFields) {
    const text = input[key]?.trim()
    if (!text) continue
    const valid = key === 'revenue' ? /^\d+(?:\.\d{1,2})?$/ : /^\d+$/
    const value = Number(text)
    if (!valid.test(text) || value > Number.MAX_SAFE_INTEGER) throw new Error(metricNames[key] + '需填写有效的非负' + (key === 'revenue' ? '金额（最多两位小数）' : '整数') + '。')
    values[key]=value
  }
  if (!Object.keys(values).length) throw new Error('请填写至少一项经营数据。')
  const parsed = metricSchema.safeParse({ ...recordId(),productId:input.productId,channel:input.channel,date:input.date,values })
  if (!parsed.success) throw new Error('请选择产品，填写渠道，以及有效的 YYYY-MM-DD 统计日期。')
  return parsed.data
}

export const metricKey = ({ productId,channel,date }: Pick<Metric,'productId'|'channel'|'date'>) =>
  JSON.stringify([productId,normalized(channel),date])
export function previewCsv(csv: ReturnType<typeof parseCsv>, mapping: Mapping, products: Project[], existing: Metric[]): Preview[] {
  if (['productId','channel','date'].some(key => mapping[key as CsvField] === undefined)) throw new Error('请映射产品、销售渠道和统计日期。')
  const mapped = Object.values(mapping)
  if (new Set(mapped).size !== mapped.length) throw new Error('同一个 CSV 列只能映射到一个字段。')
  const unique = new Set(existing.map(metricKey))
  return csv.data.map((entry,index) => {
    const row=index+2
    try {
      if (entry.length !== csv.headers.length) throw new Error('列数与表头不符。')
      const fields = Object.fromEntries(csvFields.map(field => [field,entry[mapping[field] ?? -1]?.trim() ?? ''])) as Row
      const name = normalized(fields.productId)
      const id = products.find(product => product.id === fields.productId)?.id
      const matching = products.filter(product => normalized(product.info.name) === name)
      if (!id && matching.length > 1) throw new Error('产品名称不唯一，请使用产品 ID。')
      fields.productId = id ?? matching[0]?.id ?? ''
      if (!fields.productId) throw new Error('找不到该产品。')
      const metric = newMetric(fields)
      const key = metricKey(metric)
      if (unique.has(key)) return { row,duplicate:true,metric,error:'产品、渠道、日期组合已存在。' }
      unique.add(key)
      return { row,metric }
    } catch (error) { return { row,error:(error as Error).message } }
  })
}
export function aggregate(rows: Metric[]) {
  const sum = (field:MetricField) => {
    const observed = rows.flatMap(row => row.values[field] === undefined ? [] : [row.values[field]])
    return observed.length ? observed.reduce((total,value) => total+value,0) : undefined
  }
  const ratio = (numerators:MetricField[], denominator:MetricField) => {
    const complete = rows.filter(row => [...numerators,denominator].every(field => row.values[field] !== undefined))
    const total = complete.reduce((all,row) => all + row.values[denominator]!,0)
    return { value:total > 0 ? complete.reduce((all,row) => all + numerators.reduce((n,key) => n+row.values[key]!,0),0)/total : undefined,
      coverage:complete.length }
  }
  return {
    totals:Object.fromEntries(metricFields.map(field => [field,sum(field)])) as Partial<Record<MetricField,number>>,
    rates:{
      reading:ratio(['reads'],'impressions'), interactions:ratio(['likes','saves','comments','shares'],'reads'),
      inquiries:ratio(['inquiries'],'reads'), conversion:ratio(['orders'],'inquiries'),
      average:ratio(['revenue'],'orders'), refunds:ratio(['refunds'],'orders'),
    },
  }
}
