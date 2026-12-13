import { z } from 'zod'
import type { ApiKind, ApiProvider } from './providers'

const models = z.object({
  text: z.object({ agnes: z.string().optional(), deepseek: z.string().optional(), mimo: z.string().optional() }),
  image: z.object({ agnes: z.string().optional() }),
})
export type ServerModels = Record<ApiKind, Partial<Record<ApiProvider, string>>>
export const noServerModels: ServerModels = { text: {}, image: {} }
const credentialSettings = z.object({
  setupRequired:z.boolean(),user:z.string(),signInRequired:z.boolean().optional(),
  configured:z.object({ agnes:z.boolean(),agnesImage:z.boolean(),deepseek:z.boolean(),mimo:z.boolean() }),
})
export type CredentialSettings = z.infer<typeof credentialSettings>
export type CredentialField = keyof CredentialSettings['configured']

export async function loadCredentialSettings(signal:AbortSignal) {
  const result = await fetch('/api/models/settings',{ signal,cache:'no-store',credentials:'same-origin' })
  if (!result.ok || !result.headers.get('content-type')?.includes('application/json')) return undefined
  const parsed = credentialSettings.safeParse(await result.json())
  return parsed.success ? parsed.data : undefined
}
export async function saveCredentialSettings(data:{ keys:Partial<Record<CredentialField,string>>; setupCode?:string; password?:string }) {
  const response = await fetch('/api/models/settings',{
    method:'PUT',headers:{ 'Content-Type':'application/json' },credentials:'same-origin',redirect:'error',body:JSON.stringify(data),
  })
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const detail = z.object({error:z.string()}).safeParse(body)
    throw new Error(detail.success ? detail.data.error : '服务器未能保存密钥。')
  }
  return credentialSettings.parse(body)
}

export async function loadServerModels(signal: AbortSignal): Promise<ServerModels> {
  const result = await fetch('/api/models', { signal, cache: 'no-store', credentials: 'same-origin' })
  if (!result.ok || !result.headers.get('content-type')?.includes('application/json')) return noServerModels
  const parsed = models.safeParse(await result.json())
  return parsed.success ? parsed.data : noServerModels
}

export function requestServerModel(
  kind: ApiKind,
  provider: ApiProvider | undefined,
  prompt: string,
  signal: AbortSignal,
  transport = fetch,
  orientation?: 'landscape' | 'portrait',
) {
  const payload = kind === 'image' && orientation ? { provider, prompt, orientation } : { provider, prompt }
  return transport(`/api/models/${kind}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload), credentials: 'same-origin', redirect: 'error', signal,
  })
}
