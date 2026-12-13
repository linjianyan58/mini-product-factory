import { useState } from 'react'
import { providerSettings, supportedProviders, type ApiKind, type ApiProvider, type ApiSettings } from './providers'
import type { ServerModels } from './server-models'

type Profiles = { active?: ApiProvider; entries: Partial<Record<ApiProvider, ApiSettings>> }

export function useApiProfiles(kind: ApiKind, models: ServerModels[ApiKind]) {
  const [profiles, setProfiles] = useState<Profiles>({ entries: {} })
  const active = profiles.active ?? supportedProviders[kind].find(id => models[id]) ?? 'agnes'
  function resolve(provider: ApiProvider): ApiSettings {
    const serverModel = models[provider]
    return serverModel
      ? { provider, model: serverModel, endpoint: '', key: '', serverManaged: true }
      : profiles.entries[provider] ?? providerSettings(kind, provider)
  }
  const api = resolve(active)

  function change(next: ApiSettings) {
    const provider = next.provider ?? 'custom'
    setProfiles(current => ({
      active: provider,
      entries: { ...current.entries,
        [provider]: provider === (current.active ?? active) ? next : current.entries[provider] ?? next,
      },
    }))
  }
  return { api, change, resolve }
}
