import { z } from 'zod'
import { engineFor, isEngineId, type EngineConfig, type EngineId, type RuntimeProduct } from './engines/registry'
import { infoSchema, parseConfig, themeSchema, type Product, type Theme } from './schema'
import { defaultTheme } from '../data/themes'

const shellSchema = z.object({
  schemaVersion: z.literal(2), id: z.string().min(1), engineId: z.string(),
  engineVersion: z.number().int().positive(), createdAt: z.iso.datetime(), updatedAt: z.iso.datetime(),
  status: z.enum(['draft', 'exported']), info: infoSchema, theme: themeSchema, config: z.unknown(),
  coverPrompt: z.string().max(6000).optional(),
  live: z.object({ enabled: z.boolean().optional(), origin: z.string().max(300).optional() }).optional(),
})
type Shell = z.output<typeof shellSchema>
export type ProjectFor<K extends EngineId> = Omit<Shell, 'engineId' | 'config'> & { engineId: K; config: EngineConfig<K> }
export type Project = { [K in EngineId]: ProjectFor<K> }[EngineId]
export type ProductSummary = Pick<Project,'id'|'engineId'|'updatedAt'> & { info:Pick<Project['info'],'name'> }
export type ProjectEdit = (update: (current: Project) => Project) => void

export function migrateQuiz(product: Product): ProjectFor<'quiz'> {
  const { id, info, theme, updatedAt, status, dimensions, questions, results, reportLabels, storyComposer } = product
  return { schemaVersion: 2, id, info, theme, createdAt: updatedAt, updatedAt, status, engineId: 'quiz',
    engineVersion: engineFor('quiz').version, config: { dimensions, questions, results, reportLabels, ...(storyComposer ? { storyComposer } : {}) } }
}

function invalid(error: z.ZodError, prefix = ''): never {
  throw new Error(error.issues.slice(0, 8).map(issue => `${prefix}${issue.path.join('.') || '文件'}：${issue.message}`).join('\n'))
}

export function parseProject(input: unknown): Project {
  if (typeof input === 'object' && input && 'schemaVersion' in input && input.schemaVersion === 1) return migrateQuiz(parseConfig(input))
  const shell = shellSchema.safeParse(input)
  if (!shell.success) return invalid(shell.error)
  const { engineId, engineVersion } = shell.data
  if (!isEngineId(engineId)) throw new Error(`不支持的产品引擎：${engineId}`)
  const engine = engineFor(engineId)
  if (engineVersion !== engine.version) throw new Error(`不支持的${engine.name}版本：${engineVersion}`)
  const config = engine.schema.safeParse(shell.data.config)
  if (!config.success) return invalid(config.error, 'config.')
  return { ...shell.data, engineId, config: config.data } as Project
}

export const runtimeProduct = <C>(project: RuntimeProduct<C>): RuntimeProduct<C> =>
  ({ info: project.info, theme: project.theme, config: project.config })

export function createProject<K extends EngineId>(engineId: K, theme: Theme = defaultTheme): ProjectFor<K> {
  const engine = engineFor(engineId)
  const now = new Date().toISOString()
  return { schemaVersion: 2, id: crypto.randomUUID(), createdAt: now, updatedAt: now,
    engineId, engineVersion: engine.version, status: 'draft', theme: structuredClone(theme),
    info: { name: engineId === 'quiz' ? '未命名测试' : `未命名${engine.name}`, subtitle: '', description: '',
      cover: '', opening: '', instructions: '', duration: '', resultNote: '', disclaimer: '', brand: '',
      price: '', originalPrice: '', audience: '', faq: '', showDisclaimer: true },
    config: engine.defaults(),
  }
}

export const createAnyProject = (id: EngineId, theme?: Theme): Project => createProject(id, theme) as Project

export function freshCopy(project: Project, name = project.info.name): Project {
  const now = new Date().toISOString()
  return { ...structuredClone(project), id: crypto.randomUUID(), createdAt: now, updatedAt: now,
    status: 'draft', info: { ...project.info, name } }
}
