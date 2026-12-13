export type ApiProvider = 'agnes' | 'deepseek' | 'mimo' | 'custom'
export type ApiKind = 'text' | 'image'
export type ApiSettings = { endpoint: string; key: string; model: string; provider?: ApiProvider; serverManaged?: boolean }
export const agnesEndpoint = 'https://api.agnes-ai.cn/v1'

export const providerLabels: Record<ApiProvider, string> = {
  agnes: 'Agnes（中国站）', deepseek: 'DeepSeek', mimo: '小米 MiMo', custom: '自定义兼容接口',
}

export const supportedProviders: Record<ApiKind, ApiProvider[]> = {
  text: ['agnes', 'deepseek', 'mimo', 'custom'],
  image: ['agnes', 'custom'],
}

const custom = { endpoint: '', models: [] }

export function providerPreset(kind: ApiKind, provider: ApiProvider) {
  if (provider === 'custom') return custom
  if (kind === 'image') return provider === 'agnes' ? { ...catalog.image.agnes, endpoint: agnesEndpoint } : custom
  if (provider === 'agnes') return { ...catalog.text.agnes, endpoint: agnesEndpoint }
  if (provider === 'mimo') return { ...catalog.text.mimo, endpoint: catalog.text.mimo.endpoint.replace(/\/chat\/completions$/, '') }
  return catalog.text.deepseek
}

export function providerSettings(kind: ApiKind, provider: ApiProvider): ApiSettings {
  const preset = providerPreset(kind, provider)
  return { provider, endpoint: preset.endpoint, model: preset.models[0] ?? '', key: '' }
}
import catalog from '../data/model-providers.json'

