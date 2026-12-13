import { z } from 'zod'
import { productSchema, type Product } from '../schema'
import { checkReachability, checkStructure, productImages } from '../validation'
import { newProduct } from '../../services/products'
import quizRuntime from '../runtime/player.generated.js?raw'
import quizStyles from '../runtime/quiz.css?raw'
import { defineEngine, type EngineDefinition, type RuntimeProduct } from './definition'
import { custom } from './custom'
import { party } from './party'
import { story } from './story'
import { utility } from './utility'
export type { RuntimeProduct } from './definition'

export const quizConfigSchema = productSchema.pick({ questions: true, dimensions: true, results: true, reportLabels: true, storyComposer: true })
export type QuizConfig = z.infer<typeof quizConfigSchema>

export function asQuiz(project: RuntimeProduct<QuizConfig>): Product {
  return {
    schemaVersion: 1, id: 'quiz-adapter', type: 'quiz', updatedAt: '2025-01-01T00:00:00.000Z', status: 'draft',
    info: project.info, theme: project.theme, ...project.config,
  }
}

const quiz = defineEngine({
  name: '互动测试', description: '用问答、评分维度与结果画像生成个性化报告。', version: 1,
  schema: quizConfigSchema,
  defaults: () => quizConfigSchema.parse(newProduct()),
  validate: project => {
    const product = asQuiz(project)
    const issues = checkStructure(product)
    if (!issues.some(issue => issue.level === 'error')) issues.push(...checkReachability(product))
    return issues
  },
  images: project => productImages(asQuiz(project)).filter(image => image.section !== 'info' && image.section !== 'theme'),
  summary: config => `${config.questions.length} 道题 · ${config.results.length} 种结果`,
  runtime: quizRuntime, styles: quizStyles,
})

export const engines = { quiz, story, utility, party, custom }
export type EngineId = keyof typeof engines
export const engineIds = Object.keys(engines) as EngineId[]
export function isEngineId(value: unknown): value is EngineId {
  return typeof value === 'string' && Object.hasOwn(engines, value)
}
export type EngineConfig<K extends EngineId> = z.output<(typeof engines)[K]['schema']>

// A discriminated project and its registry entry always share the same engine ID.
export function engineFor<K extends EngineId>(id: K): EngineDefinition<EngineConfig<K>> {
  return engines[id] as unknown as EngineDefinition<EngineConfig<K>>
}
