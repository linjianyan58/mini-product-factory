import type { Info, Product, Question, QuizResult } from '../core/schema'
import { dimensionKeys } from '../core/scoring'
import { defaultTheme } from '../data/themes'
import labels from '../data/templates/report-labels.json'

export const uid = () => crypto.randomUUID()

export function newProduct(): Product {
  const info: Info = {
    name: '未命名测试', subtitle: '', description: '', cover: '', opening: '', instructions: '',
    duration: '', resultNote: '', disclaimer: '', brand: '', price: '', originalPrice: '', audience: '', faq: '', showDisclaimer: true,
  }
  return { schemaVersion: 1, id: uid(), type: 'quiz', updatedAt: new Date().toISOString(),
    status: 'draft', info, questions: [], dimensions: [], results: [], theme: { ...defaultTheme }, reportLabels: { ...labels } }
}

export function duplicateProduct(product: Product): Product {
  return { ...structuredClone(product), id: uid(), status: 'draft', updatedAt: new Date().toISOString(),
    info: { ...product.info, name: `${product.info.name}（副本）` } }
}

export const newOption = (product: Product) =>
  ({ id: uid(), text: '', description: '', image: '', scores: dimensionKeys(product.dimensions, 0) })

export function newQuestion(product: Product): Question {
  return { id: uid(), title: '', description: '', image: '', options: [newOption(product), newOption(product)] }
}

export function newResult(product: Product): QuizResult {
  return { id: uid(), name: '', subtitle: '', era: '', identity: '', occupation: '', traits: '',
    story: '', wish: '', mapping: '', keywords: [], image: '', profile: dimensionKeys(product.dimensions, 50),
    weights: dimensionKeys(product.dimensions, 1) }
}
