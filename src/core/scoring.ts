import type { Product } from './schema'

export type Answers = Record<string, string>
export type Rating = { id: string; name: string; score: number }
export const dimensionKeys = <T>(dimensions: Product['dimensions'], value: T) =>
  Object.fromEntries(dimensions.map(dimension => [dimension.id, value]))

export function scoreQuiz(product: Pick<Product, 'questions' | 'dimensions' | 'results'>, answers: Answers) {
  const scores = Object.fromEntries(product.dimensions.map(({ id }) => {
    let total = 0
    let minimum = 0
    let maximum = 0
    for (const question of product.questions) {
      if (!question.options.length) continue
      let min = Infinity
      let max = -Infinity
      let chosen: number | undefined
      for (const option of question.options) {
        const score = option.scores[id] ?? 0
        min = Math.min(min, score)
        max = Math.max(max, score)
        if (option.id === answers[question.id]) chosen = score
      }
      total += chosen ?? min
      minimum += min
      maximum += max
    }
    return [id, maximum === minimum ? 50 : Math.max(0, Math.min(100, (total - minimum) / (maximum - minimum) * 100))]
  }))
  const ratings = product.results.map((result, order) => {
    let distance = 0
    let weight = 0
    for (const dimension of product.dimensions) {
      const id = dimension.id
      const factor = result.weights[id] ?? 0
      distance += factor * Math.abs(scores[id] - (result.profile[id] ?? 50))
      weight += factor
    }
    return { id: result.id, name: result.name, score: weight > 0 ? Math.max(0, 100 - distance / weight) : 0, order }
  }).sort((a, b) => b.score - a.score || a.order - b.order)
  return { scores, ratings, result: product.results[ratings[0]?.order] }
}

export function randomAnswers(product: Pick<Product, 'questions'>, random = Math.random): Answers {
  return Object.fromEntries(product.questions.flatMap(question => {
    const option = question.options[Math.floor(random() * question.options.length)]
    return option ? [[question.id, option.id]] : []
  }))
}
