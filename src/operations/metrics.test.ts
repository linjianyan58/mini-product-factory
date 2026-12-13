import { expect,it } from 'vitest'
import { createProject } from '../core/project'
import { aggregate, autoMapping, parseCsv, previewCsv } from './metrics'
it('maps UTF-8 CSV with escaped fields, ignores duplicates and leaves missing metrics absent', () => {
  const product = createProject('quiz')
  product.info.name = '测试，名'
  const csv = parseCsv('\uFEFF产品,渠道,日期,曝光量,阅读量,咨询量,订单量,销售额\r\n"测试，名","有""引号""的渠道",2026-11-19,50,10,,0,0\r\n"测试，名","有""引号""的渠道",2026-11-19,20,2,4,2,40')
  const rows = previewCsv(csv,autoMapping(csv.headers),[product],[])
  expect(rows[0].metric?.channel).toBe('有"引号"的渠道')
  expect(rows[1].duplicate).toBe(true)
  const data = aggregate([rows[0].metric!])
  expect(data.totals.orders).toBe(0)
  expect(data.totals.inquiries).toBeUndefined()
  expect(data.rates.reading).toEqual({ value:0.2, coverage:1 })
  expect(data.rates.average.value).toBeUndefined()
  expect(data.rates.conversion.value).toBeUndefined()
})
it('preserves embedded line breaks and catches malformed input', () => {
  expect(parseCsv('a,b\n"多\n行",1').data).toEqual([['多\n行','1']])
  expect(() => parseCsv('a,b\n"未闭合,1')).toThrow('未闭合')
})
