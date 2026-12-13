import { z } from 'zod'
import { parseProject, type Project } from '../core/project'
import { themeSchema } from '../core/schema'
import { kitStateSchema } from './marketing-format'

const str = z.string()
const uuid = str.min(1)
const date = z.iso.datetime()
const versioned = { schemaVersion: z.literal(1), id: uuid }
const projectSchema = z.unknown().transform((value, ctx): Project => {
  try { return parseProject(value) } catch (error) {
    ctx.addIssue({ code: 'custom', message: (error as Error).message })
    return z.NEVER
  }
})
export const planSchema = z.object({
  name: str.trim().min(1), positioning: str.trim().min(1), audience: str.trim().min(1),
  gameplay: str.trim().min(1), engine: z.enum(['quiz','story','utility','party','custom']), distinction: str.trim().min(1),
  themeId: str, amount: z.number().int().min(1).max(100), structure: str, outcomes: str, sharing: str,
})
const seriesPlanning = z.object({
  id:uuid,createdAt:date,brief:str,plans:z.array(planSchema).min(1).max(12),taskId:uuid.optional(),
})
export const seriesSchema = z.object({
  ...versioned, name: str, description: str, cover: str, category: str, themeId: str,
  productIds: z.array(uuid), createdAt: date, updatedAt: date,
  status: z.enum(['draft','active','archived']), history: z.array(z.object({ at: date, note: str })),
  planning:seriesPlanning.optional(),
})
const pitch = str.trim().min(1).max(650)
export const inspirationSchema = z.object({
  kind:z.enum(['single','series']), name:str.trim().min(1).max(80), description:pitch, category:str.trim().min(1).max(60),
  themeId:uuid, audience:pitch, hook:pitch, opportunity:pitch, validation:pitch, risk:pitch,
  plans:z.array(planSchema).min(1).max(6),
})
const savedIdea = inspirationSchema.extend({ id:uuid, seriesId:uuid.optional(), taskId:uuid.optional() })
const inspirationRunSchema = z.object({
  ...versioned, createdAt:date, topic:str, audience:str, channel:str,
  ideas:z.array(savedIdea).min(1).max(3),
})
const taskItem = planSchema.extend({
  id: uuid, state: z.enum(['pending','generating','review','done','failed']), error: str,
  draft: projectSchema.optional(),
})
export const taskSchema = z.object({
  ...versioned, name: str, brief: str, seriesId: str, sharedCover: z.boolean(), sharedBackground: z.boolean(),
  state: z.enum(['waiting','generating','paused','review','complete','partial','cancelled']),
  createdAt: date, items: z.array(taskItem),
  shared: z.object({
    themes:z.array(themeSchema), cover:str, background:str, mobileBackground:str.default(''),
    components:z.object({ brand:str, disclaimer:str, button:themeSchema.shape.button, card:themeSchema.shape.card, resultCard:themeSchema.shape.resultCard }).optional(),
  }).optional(),
})

export const qaCheckSchema = z.object({
  name: str, status: z.enum(['passed','warning','error','skipped']), details: str, reproduction: str,
  impact: str, fix: str,
})
export const reportSchema = z.object({
  ...versioned, productId: uuid, projectFingerprint: str, createdAt: date, checks: z.array(qaCheckSchema),
})
export const versionSchema = z.object({
  ...versioned, productId: uuid, name: str, notes: str, createdAt: date, snapshot: projectSchema,
})
export const releaseSchema = z.object({
  ...versioned, productId: uuid, versionId: uuid, reportId: uuid, createdAt: date,
  filename: str, html: str, bytes: z.number().int().nonnegative(), sha256: str, kind: z.enum(['html','package']),
  archive: z.string().regex(/^data:application\/zip;base64,[a-z0-9+/=]+$/i).optional(),
})
export const marketingSchema = z.object({
  ...versioned, name: str, subtitle: str, introduction: str, selling: str, instructions: str,
  scenarios: str, notices: str, delivery: str, faq: str, price: str.optional(), cover: str, preview: str,
  copy: z.array(z.object({ id: uuid, angle: str, title: str, body: str, selling: str })),
  assets: z.array(z.object({ id: uuid, name: str, data: str, createdAt: date, projectUpdatedAt: str.optional() })),
  aiKit: kitStateSchema.optional(),
})
export const metricFields = ['impressions','reads','likes','saves','comments','shares','inquiries','orders','revenue','refunds'] as const
export type MetricField = typeof metricFields[number]
export const metricSchema = z.object({
  ...versioned, productId: uuid, channel: str.trim().min(1), date: z.iso.date(),
  values: z.partialRecord(z.enum(metricFields), z.number().finite().nonnegative()),
})
const productMeta = z.object({
  category: str, tags: z.array(str), archived: z.boolean(), phase:z.enum(['draft','producing','pending']).optional(),
})
export const operationsSchema = z.object({
  schemaVersion: z.literal(1), series: z.array(seriesSchema), tasks: z.array(taskSchema),
  metadata: z.record(uuid, productMeta), reports: z.array(reportSchema), versions: z.array(versionSchema),
  releases: z.array(releaseSchema), marketing: z.record(uuid, marketingSchema), metrics: z.array(metricSchema),
  inspirationRuns:z.array(inspirationRunSchema).default([]),
})
export type Ops = z.infer<typeof operationsSchema>
export type Series = z.infer<typeof seriesSchema>
export type SeriesPlanning = z.infer<typeof seriesPlanning>
export type Plan = z.infer<typeof planSchema>
export type Idea = z.infer<typeof savedIdea>
export type InspirationRun = z.infer<typeof inspirationRunSchema>
export type Task = z.infer<typeof taskSchema>
export type TaskItem = z.infer<typeof taskItem>
export type Report = z.infer<typeof reportSchema>
export type QACheck = z.infer<typeof qaCheckSchema>
export type Snapshot = z.infer<typeof versionSchema>
export type Release = z.infer<typeof releaseSchema>
export type Marketing = z.infer<typeof marketingSchema>
export type Metric = z.infer<typeof metricSchema>
export type Meta = z.infer<typeof productMeta>

export const now = () => new Date().toISOString()
export const recordId = () => ({ schemaVersion: 1 as const, id: crypto.randomUUID() })
export const initialOps = (): Ops => ({
  schemaVersion: 1, series: [], tasks: [], metadata: {}, reports: [], versions: [], releases: [], marketing: {}, metrics: [], inspirationRuns:[],
})
export const initialMeta = (): Meta => ({ category: '', tags: [], archived: false })
export function parseOps(value: unknown) {
  return operationsSchema.parse(value)
}
export function recoverTasks(ops: Ops): Ops {
  return { ...ops, tasks: ops.tasks.map(task => task.state === 'generating' ? {
    ...task, state: 'paused', items: task.items.map(item => item.state === 'generating' ? { ...item, state: 'pending' } : item),
  } : task) }
}
