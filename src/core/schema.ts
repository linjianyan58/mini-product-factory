import { z } from 'zod'
import labels from '../data/templates/report-labels.json'
import tokens from '../data/themes/tokens.json'
import { visualStyleIds } from './visual-styles'

export const imagePattern = /^data:image\/(?:png|jpeg|webp|gif|avif);base64,[a-z0-9+/]+={0,2}$/i
const text = z.string()
const id = text.min(1).refine(value => !Object.hasOwn(Object.prototype, value), 'ID 和保留字段冲突。')
const number = z.number().finite().min(-1e9).max(1e9)
const scores = z.record(id, number)
const labelSchema = z.object({ era: text, identity: text, occupation: text, traits: text, story: text, wish: text, mapping: text })
export type ReportLabels = z.infer<typeof labelSchema>
export const infoSchema = z.object({
  name: text, subtitle: text, description: text, cover: text, opening: text, instructions: text,
  duration: text, resultNote: text, disclaimer: text, brand: text,
  price: text.default(''), originalPrice: text.default(''), audience: text.default(''),
  faq: text.default(''), showDisclaimer: z.boolean().default(true),
})
const dimension = z.object({ id, name: text, description: text })
const option = z.object({ id, text, description: text, image: text, needsImage: z.boolean().optional(), scores })
const question = z.object({ id, title: text, description: text, image: text, needsImage: z.boolean().optional(), options: z.array(option) })
const result = z.object({
  id, name: text, subtitle: text, era: text, identity: text, occupation: text, traits: text,
  story: text, wish: text, mapping: text, keywords: z.array(text), image: text,
  profile: z.record(id, number.min(0).max(100)), weights: z.record(id, number.min(0)),
})
export const storyFragmentSlots = ['opening', 'turning', 'detail', 'ending'] as const
export type StoryFragmentSlot = (typeof storyFragmentSlots)[number]
const storyFragmentSchema = z.object({
  id,
  slot: z.enum(storyFragmentSlots),
  title: text.default(''),
  text,
  dimensionId: text.optional(),
  minScore: number.min(0).max(100).optional(),
  maxScore: number.min(0).max(100).optional(),
  resultIds: z.array(text).optional(),
  questionId: text.optional(),
  optionId: text.optional(),
  priority: number.int().min(0).max(100).default(10),
})
export const storyComposerSchema = z.object({
  enabled: z.boolean().default(false),
  title: text.default('专属故事拼接'),
  fragments: z.array(storyFragmentSchema).default([]),
})
export type StoryFragment = z.infer<typeof storyFragmentSchema>
export type StoryComposer = z.infer<typeof storyComposerSchema>
const hex = text.regex(/^#[0-9a-f]{6}$/i)
const tokenSchema = z.object({
  muted: hex.nullable(), accent: hex.nullable(), success: hex, warning: hex, error: hex,
  headingFont: z.enum(['inherit','serif','sans','mono']), headingWeight: number.int().min(400).max(900),
  bodyWeight: number.int().min(300).max(700), lineHeight: number.min(1.2).max(2.3),
  pageWidth: number.min(420).max(1440), pageSpacing: number.min(12).max(100),
  contentPadding: number.min(8).max(84), cardGap: number.min(4).max(42), imageRadius: number.min(0).max(48),
  inputStyle: z.enum(['filled','outline']), tabStyle: z.enum(['outline','filled']),
  presentation: z.enum(['standard','editorial','illustrated','instrument']),
  progressStyle: z.enum(['rounded','square']), modalStyle: z.enum(['border','soft']),
  texture: z.enum(['none','paper','tiles','aura','dots','grid']), shadow: z.enum(['auto','none','soft','offset']), motion: z.enum(['gentle','immersive','none']),
})
const baseTokens = tokenSchema.parse(tokens)
export const themeSchema = z.object({
  id, name: text, styleId: z.enum(visualStyleIds).optional(),
  primary: text.regex(/^#[0-9a-f]{6}$/i), secondary: text.regex(/^#[0-9a-f]{6}$/i),
  background: text.regex(/^#[0-9a-f]{6}$/i), textColor: text.regex(/^#[0-9a-f]{6}$/i),
  surface: text.regex(/^#[0-9a-f]{6}$/i), buttonText: text.regex(/^#[0-9a-f]{6}$/i),
  border: text.regex(/^#[0-9a-f]{6}$/i), radius: number.min(0).max(48),
  fontSize: number.min(12).max(24), font: z.enum(['serif','sans']),
  card: z.enum(['border','soft','flat']), button: z.enum(['solid','outline']),
  resultCard: z.enum(['frame','plain']), backgroundImage: text, mobileBackgroundImage: text.default(''),
  coverLayout: z.enum(['framed','full']),
  tokens: tokenSchema.partial().transform(partial => ({ ...baseTokens, ...partial })).prefault({}),
})
export const productSchema = z.object({
  schemaVersion: z.literal(1), id, type: z.literal('quiz'), updatedAt: text.datetime(),
  status: z.enum(['draft','exported']), info: infoSchema, questions: z.array(question),
  dimensions: z.array(dimension), results: z.array(result), theme: themeSchema,
  reportLabels: labelSchema.default(() => ({ ...labels })),
  storyComposer: storyComposerSchema.optional(),
})

export type Product = z.infer<typeof productSchema>
export type Theme = z.infer<typeof themeSchema>
export type Info = Product['info']
export type Dimension = Product['dimensions'][number]
export type Question = Product['questions'][number]
export type Option = Question['options'][number]
export type QuizResult = Product['results'][number]

export function parseConfig(input: unknown): Product {
  // Add future migrations here before validating the current schema.
  if (!input || typeof input !== 'object' || !('schemaVersion' in input) || input.schemaVersion !== 1) {
    throw new Error('此文件的配置版本不受支持（当前版本为 1）。')
  }
  const parsed = productSchema.safeParse(input)
  if (!parsed.success) {
    const path = parsed.error.issues[0].path.join('.')
    throw new Error(`配置格式有误，请检查 ${path || '文件内容'}。`)
  }
  return parsed.data
}
