import { z } from 'zod'

const id = z.string().min(1).max(100).regex(/^[\w-]+$/).refine(key => !Object.hasOwn(Object.prototype, key))
const amount = z.number().finite().min(-1e9).max(1e9)
export const storyTypes = ['start', 'scene', 'choice', 'condition', 'ending'] as const
export const storyLabels = { start: '开始', scene: '剧情', choice: '选择', condition: '条件', ending: '结局' }
export const comparison = ['>', '>=', '<', '<=', '==', '!='] as const
export const storySchema = z.object({
  startId: z.string(),
  variables: z.array(z.object({ id, name: z.string(), initial: amount })).max(50),
  nodes: z.array(z.object({
    id, type: z.enum(storyTypes), name: z.string(), text: z.string(), image: z.string(), next: z.string(),
    x: z.number().finite().min(-10000).max(10000), y: z.number().finite().min(-10000).max(10000),
    options: z.array(z.object({ id, label: z.string(), description: z.string(), next: z.string(), changes: z.record(id, amount) })).max(50),
    rules: z.array(z.object({ id, variable: z.string(), op: z.enum(comparison), value: amount, next: z.string() })).max(50),
  })).max(300),
})
export type StoryConfig = z.infer<typeof storySchema>
export type StoryNode = StoryConfig['nodes'][number]
export type StoryKind = StoryNode['type']
export type StoryOption = StoryNode['options'][number]
export type StoryRule = StoryNode['rules'][number]

export function newNode(type: StoryKind, index: number, id: string = crypto.randomUUID()): StoryNode {
  return { id, type, name: storyLabels[type], text: '', image: '', next: '', options: [], rules: [],
    x: 32 + (index % 4) * 230, y: 36 + Math.floor(index / 4) * 125 }
}
export function newStory(): StoryConfig {
  return { startId: 'start', variables: [], nodes: [newNode('start', 0, 'start')] }
}
