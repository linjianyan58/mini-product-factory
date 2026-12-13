import { useState } from 'react'
import { z } from 'zod'
import { Field, Panel, SelectField } from '../components/fields'
import { providerLabels, type ApiProvider, type ApiSettings } from '../services/providers'
import { hostedStorage } from '../services/server-workspace'
import { useLocalRecord } from '../services/local-record'

const providers = z.enum(['','agnes','deepseek','mimo','custom'])
const choice = z.object({ provider:providers, model:z.string() })
const tasks = { planning:'策划方案', production:'生成产品配置', optimization:'局部优化', marketing:'营销文案' }
type Task = keyof typeof tasks
const schema = z.partialRecord(z.enum(['planning','production','optimization','marketing']),choice)
type Choices = z.infer<typeof schema>
const emptyChoices = ():Choices => ({})
const parseChoices = (raw:unknown) => schema.parse(raw)
export function useTaskModels(defaultApi: ApiSettings, resolve: (provider: ApiProvider) => ApiSettings) {
  const record = useLocalRecord('task-models',emptyChoices,parseChoices)
  const value = record.value
  async function set(task: Task, fields: z.infer<typeof choice>) {
    return record.update(previous => ({ ...previous,[task]:fields }))
  }
  function forTask(task: Task): ApiSettings {
    const selected = value[task]
    const profile = selected?.provider ? resolve(selected.provider) : defaultApi
    const api = hostedStorage && !profile.serverManaged ? defaultApi : profile
    return api.serverManaged || !selected?.model.trim() ? api : { ...api, model:selected.model.trim() }
  }
  return { value, set, forTask, configured: Object.entries(providerLabels).filter(([provider]) => !hostedStorage || resolve(provider as ApiProvider).serverManaged) }
}
export function TaskModelSettings({ models }: { models: ReturnType<typeof useTaskModels> }) {
  const [error,setError] = useState('')
  return <Panel title="按任务指定文字模型" description="每个任务可沿用当前文字模型，或使用另一家已配置的文字接口。托管模型的 ID 由服务器配置确定。">
    {Object.entries(tasks).map(([key,label]) => {
      const id = key as Task
      const choice = models.value[id] ?? { provider:'' as const, model:'' }
      const api = models.forTask(id)
      const write = async (value: typeof choice) => {
        try {
          if (!await models.set(id,value)) throw new Error()
          setError('')
        } catch { setError('任务模型偏好保存失败。') }
      }
      return <div key={id} className="ops-fields">
        <SelectField label={label} value={models.configured.some(([provider]) => provider === choice.provider) ? choice.provider : ''} choices={[[ '', '跟随文字模型' ], ...models.configured]}
          onChange={provider => void write({ provider:providers.parse(provider), model:'' })} />
        {api.serverManaged ? <p className="ops-muted">{api.model} · 服务器托管</p> :
          !hostedStorage && <Field label={label + '模型 ID'} value={choice.model} placeholder={api.model || '跟随接口配置'} onChange={model => void write({ ...choice, model })} />}
      </div>
    })}
    {error && <p role="alert">{error}</p>}
  </Panel>
}
