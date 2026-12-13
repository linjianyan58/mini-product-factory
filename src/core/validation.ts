import { imagePattern, type Product } from './schema'
import { randomAnswers, scoreQuiz, type Answers } from './scoring'

export type Section = string
export type Issue = { level: 'error' | 'warning'; section: Section; message: string; target?: string }
export type ImageRef = { url: string; section: Section; label: string; target: string }

const blank = (value: string) => !value.trim()
const duplicate = (items: { id: string }[]) => new Set(items.map(item => item.id)).size < items.length

export function productImages(product: Product): ImageRef[] {
  return [
    { url: product.info.cover, section: 'info', label: '产品封面', target: 'info-cover' },
    { url: product.theme.backgroundImage, section: 'theme', label: '页面背景 · 横版', target: 'theme-background' },
    { url: product.theme.mobileBackgroundImage, section: 'theme', label: '页面背景 · 移动竖版', target: 'theme-mobile-background' },
    ...product.questions.flatMap((question, qi) => [
      { url: question.image, section: 'questions', label: `第 ${qi + 1} 题图片`, target: question.id },
      ...question.options.map((option, oi) => ({ url: option.image, section: 'questions', label: `第 ${qi + 1} 题选项 ${oi + 1} 图片`, target: question.id })),
    ]),
    ...product.results.map((result, index) => ({ url: result.image, section: 'results', label: `结果 ${index + 1} 封面`, target: result.id })),
  ]
}

export function checkStructure(product: Product): Issue[] {
  const issues: Issue[] = []
  const add = (section: Section, message: string, target?: string, level: Issue['level'] = 'error') =>
    issues.push({ section, message, level, target })
  if (blank(product.info.name)) add('info', '请填写产品名称。', 'info-name')
  if (blank(product.info.description)) add('info', '请填写产品介绍。', 'info-description')
  if (!product.questions.length) add('questions', '至少需要一道题。')
  if (duplicate(product.questions)) add('questions', '题目 ID 重复。')
  if (!product.dimensions.length) add('dimensions', '至少需要一个评分维度。')
  if (duplicate(product.dimensions)) add('dimensions', '评分维度 ID 重复。')
  if (product.results.length < 2) add('results', '至少需要两个结果类型。')
  if (duplicate(product.results)) add('results', '结果 ID 重复。')
  const ids = new Set(product.dimensions.map(({ id }) => id))
  for (const dimension of product.dimensions) {
    if (blank(dimension.name)) add('dimensions', '请填写维度名称。', dimension.id)
    const variable = product.questions.some(question => new Set(question.options.map(option => option.scores[dimension.id] ?? 0)).size > 1)
    if (!variable) add('dimensions', `「${dimension.name || '未命名维度'}」的分数不会随选项变化，归一化后固定为 50。`, dimension.id, 'warning')
  }
  product.questions.forEach((question, qi) => {
    const label = `第 ${qi + 1} 题`
    if (blank(question.title)) add('questions', `${label}缺少题目标题。`, question.id)
    if (question.options.length < 2) add('questions', `${label}至少需要两个选项。`, question.id)
    if (duplicate(question.options)) add('questions', `${label}含有重复的选项 ID。`, question.id)
    question.options.forEach((option, oi) => {
      const prefix = `${label}选项 ${oi + 1}`
      if (blank(option.text)) add('questions', `${prefix}缺少选项文字。`, question.id)
      const entries = Object.entries(option.scores)
      if (!entries.some(([key, value]) => ids.has(key) && Number.isFinite(value))) add('questions', `${prefix}需要至少一个有效维度分值。`, question.id)
      if (entries.some(([key, value]) => !ids.has(key) || !Number.isFinite(value))) add('questions', `${prefix}包含无效评分维度或分值。`, question.id)
    })
  })
  product.results.forEach((result, index) => {
    const label = result.name.trim() || `结果 ${index + 1}`
    if (blank(result.name)) add('results', `${label}缺少结果名称。`, result.id)
    if (blank(result.story)) add('results', `「${label}」需要可展示的故事正文。`, result.id)
    if ([result.subtitle, result.era, result.identity, result.occupation, result.traits, result.wish, result.mapping].every(blank) && !result.keywords.some(word => !blank(word)) && !result.image) {
      add('results', `建议为「${label}」补充故事以外的报告内容。`, result.id, 'warning')
    }
    if ([...ids].some(id => !Object.hasOwn(result.profile, id) || !(result.profile[id] >= 0 && result.profile[id] <= 100)) ||
        Object.keys(result.profile).some(id => !ids.has(id))) {
      add('results', `「${label}」需要为每个维度填写 0–100 的画像值。`, result.id)
    }
    if ([...ids].some(id => !Object.hasOwn(result.weights, id)) ||
        Object.entries(result.weights).some(([id, weight]) => !ids.has(id) || !Number.isFinite(weight) || weight < 0) ||
        ![...ids].some(id => result.weights[id] > 0)) {
      add('results', `「${label}」每个维度需要非负权重，且至少一项大于 0。`, result.id)
    }
  })
  for (const { url, section, label, target } of productImages(product)) {
    if (url && !imagePattern.test(url)) add(section, `${label}必须是本地内嵌的位图。请重新上传。`, target)
  }
  return issues
}

export function quizWitnesses(product: Product) {
  const limit = 8192
  const combinations = product.questions.reduce((count, question) => Math.min(limit + 1, count * question.options.length), 1)
  const exact = combinations <= limit
  const winners = new Map<string, Answers>()
  const options = product.questions.map(question => question.options.length)
  const observe = (answers: Answers) => {
    const { result } = scoreQuiz(product, answers)
    if (result && !winners.has(result.id)) winners.set(result.id, answers)
  }
  let seed = 712133
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  for (let i = 0; i < (exact ? combinations : limit) && winners.size < product.results.length; i++) {
    if (!exact) {
      observe(randomAnswers(product, random))
      continue
    }
    let ordinal = i
    observe(Object.fromEntries(product.questions.map((question, index) => {
      const option = question.options[ordinal % options[index]]
      ordinal = Math.floor(ordinal / options[index])
      return [question.id, option.id]
    })))
  }
  return { winners, exact, limit }
}

export function checkReachability(product: Product): Issue[] {
  const { winners, exact, limit } = quizWitnesses(product)
  return product.results.flatMap((result, index) => {
    if (winners.has(result.id)) return []
    const prior = product.results.slice(0, index).some(other => {
      const total = (value: typeof result) => product.dimensions.reduce((sum, { id }) => sum + value.weights[id], 0)
      return product.dimensions.every(({ id }) => {
        const equalWeight = (result.weights[id] / total(result)) === (other.weights[id] / total(other))
        return equalWeight && (!result.weights[id] || other.profile[id] === result.profile[id])
      })
    })
    return [{
      level: exact || prior ? 'error' : 'warning', section: 'results', target: result.id,
      message: exact || prior ? `「${result.name}」无法成为最高匹配结果，请调整画像、权重或选项得分。` :
        `模拟 ${limit} 组答案未命中「${result.name}」，请检查它是否容易匹配。`,
    }]
  })
}

