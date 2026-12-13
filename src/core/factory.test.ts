import { describe, expect, it } from 'vitest'
import { sampleProduct } from '../data/demo'
import { newProduct, newQuestion, newResult, duplicateProduct } from '../services/products'
import { buildProductHtml, filename } from './export'
import { migrateQuiz, parseProject, runtimeProduct } from './project'
import { parseConfig } from './schema'
import { randomAnswers, scoreQuiz } from './scoring'
import { checkReachability, checkStructure } from './validation'

function fixture() {
  const product = newProduct()
  product.info.name = '阅读偏好'
  product.info.description = '选择你的周末阅读方式。'
  product.dimensions = [{ id: 'pace', name: '阅读节奏', description: '' }]
  const question = newQuestion(product)
  question.title = '如何开始阅读？'
  question.options[0].text = '慢慢读'
  question.options[0].scores.pace = -0.75
  question.options[1].text = '快速浏览'
  question.options[1].scores.pace = 1.25
  product.questions.push(question)
  for (const [name, value] of [['细读派', 0], ['速览派', 100]] as const) {
    const result = newResult(product)
    result.name = name
    result.story = '你的选择反映了你的阅读节奏。'
    result.subtitle = name
    result.profile.pace = value
    product.results.push(result)
  }
  return product
}

describe('通用评分', () => {
  it('按实际可达范围归一化负数和小数', () => {
    const product = fixture()
    const [question] = product.questions
    for (let i = 0; i < 2; i++) {
      const result = scoreQuiz(product, { [question.id]: question.options[i].id })
      expect(result.scores.pace).toBe(i * 100)
      expect(result.result.id).toBe(product.results[i].id)
      expect(result.ratings.map(rating => rating.score)).toEqual([100, 0])
    }
  })

  it('固定维度为 50，同分按配置顺序', () => {
    const product = fixture()
    const [question] = product.questions
    question.options[0].scores.pace = question.options[1].scores.pace
    const match = scoreQuiz(product, randomAnswers(product, () => .1))
    expect(match.scores.pace).toBe(50)
    expect(match.result.id).toBe(product.results[0].id)
    expect(match.ratings.map(rating => rating.score)).toEqual([50, 50])
  })

  it('比较按每个结果各自权重计算的距离', () => {
    const product = fixture()
    product.dimensions.push({ id: 'focus', name: '专注', description: '' })
    const [q] = product.questions
    q.options[0].scores.focus = 8
    q.options[1].scores.focus = 7
    product.results[0].profile = { pace: 80, focus: 80 }
    product.results[0].weights = { pace: 1, focus: 3 }
    product.results[1].profile = { pace: 10, focus: 0 }
    product.results[1].weights = { pace: 3, focus: 1 }
    const match = scoreQuiz(product, { [q.id]: q.options[0].id })
    expect(match.result.name).toBe('速览派')
    expect(match.ratings.map(rating => rating.score)).toEqual([67.5,65])
  })

  it('增删题目时重新计算归一化范围', () => {
    const product = fixture()
    const copy = structuredClone(product.questions[0])
    copy.id = 'extra'
    product.questions.push(copy)
    const [q] = product.questions
    const mixed = { [q.id]: q.options[0].id, extra: copy.options[1].id }
    expect(scoreQuiz(product, mixed).scores.pace).toBe(50)
    product.questions.pop()
    expect(scoreQuiz(product, mixed).scores.pace).toBe(0)
  })
})

describe('配置与导出', () => {
  it('示例由数据提供，并可验证命中全部 8 个结果', () => {
    const product = sampleProduct()
    expect([product.questions.length, product.dimensions.length, product.results.length]).toEqual([12,5,8])
    expect(checkStructure(product)).toEqual([])
    expect(checkReachability(product)).toEqual([])
  })

  it('识别坏权重、空选项、远程图片、重复题目 ID', () => {
    const product = fixture()
    product.results[0].weights.pace = -1
    product.info.cover = 'https://example.invalid/image.png'
    product.questions[0].options[0].text = '  '
    product.questions.push(structuredClone(product.questions[0]))
    const issues = checkStructure(product)
    expect(issues.map(issue => issue.message)).toEqual(expect.arrayContaining([
      '题目 ID 重复。', '第 1 题选项 1缺少选项文字。',
    ]))
    expect(issues.some(issue => /非负权重/.test(issue.message))).toBe(true)
    expect(issues.some(issue => /内嵌/.test(issue.message))).toBe(true)
  })

  it('穷举时识别不可达结果', () => {
    const product = fixture()
    product.results[1].profile.pace = 0
    expect(checkReachability(product)).toMatchObject([{ level: 'error', target: product.results[1].id }])
  })

  it('JSON 往返后保留配置信息，拒绝未知版本与损坏类型', () => {
    const product = fixture()
    const restored = parseConfig(JSON.parse(JSON.stringify(product)))
    expect(restored).toEqual(product)
    expect(() => parseConfig({ ...product, schemaVersion: 2 })).toThrow('版本')
    expect(() => parseConfig({ ...product, questions: null })).toThrow('questions')
  })

  it('可复制项目并独立编辑嵌套数据', () => {
    const original = fixture()
    const cloned = duplicateProduct(original)
    cloned.questions[0].options[0].text = '新的选项'
    expect(cloned.id).not.toBe(original.id)
    expect(original.questions[0].options[0].text).toBe('慢慢读')
  })

  it('HTML 只携带当前配置与内联播放器，并安全保留文本', () => {
    const product = fixture()
    product.info.name = '阅读偏好 </script><img>'
    const project = migrateQuiz(product)
    const html = buildProductHtml(project)
    expect(html).not.toMatch(/<script[^>]+src=|<link[^>]+stylesheet|前世档案馆/)
    const payload = html.match(/id="product-config">([^]*?)<\/script>/)?.[1] ?? ''
    expect(JSON.parse(payload)).toEqual(runtimeProduct(project))
    expect(filename('CON', 'html')).toBe('_CON.html')
    expect(filename('阅读偏好', 'html')).toBe('阅读偏好.html')
  })

  it('旧项目迁移保留内容、状态、主题和 ID，迁移后可再次导入', () => {
    const old = { ...sampleProduct(), status: 'exported' as const }
    const project = parseProject(old)
    expect(project).toEqual(migrateQuiz(old))
    expect(parseProject(JSON.parse(JSON.stringify(project)))).toEqual(project)
    expect(project.id).toBe(old.id)
    expect(project.theme).toEqual(old.theme)
    expect(project.status).toBe('exported')
  })
})
