import type { Project } from '../core/project'
import type { Theme } from '../core/schema'
import type { Ops } from './model'

export type OpsStore = {
  value: Ops
  read: () => Ops
  update: (transform: (value: Ops) => Ops) => Promise<boolean>
  status: 'loading' | 'saved' | 'saving' | 'failed' | 'unavailable'
  lastError?: string
  ensureProduct?: (productId: string) => Promise<void>
  hydratingProducts?: ReadonlySet<string>
  retry?: () => void
}
export type OpsPage = { ops: OpsStore; products: Project[]; themes: Theme[]; open: (id: string) => void }
