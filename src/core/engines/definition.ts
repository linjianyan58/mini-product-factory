import type { z } from 'zod'
import type { Info, Theme } from '../schema'
import type { ImageRef, Issue } from '../validation'

export type RuntimeProduct<C> = { info: Info; theme: Theme; config: C }
export type EngineDefinition<C> = {
  name: string
  description: string
  version: number
  schema: z.ZodType<C>
  defaults: () => C
  validate: (project: RuntimeProduct<C>) => Issue[]
  images: (project: RuntimeProduct<C>) => ImageRef[]
  summary: (config: C) => string
  runtime: string
  styles?: string
}
export const defineEngine = <C>(definition: EngineDefinition<C>) => definition
