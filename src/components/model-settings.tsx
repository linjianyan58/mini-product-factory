import { useId } from 'react'
import { Field, SelectField } from './fields'
import { providerLabels, providerPreset, providerSettings, supportedProviders, type ApiProvider, type ApiSettings } from '../services/providers'
import { hostedStorage } from '../services/server-workspace'

export function ModelSettings({ api, change, image = false, reuseAgnesKey }: {
  api: ApiSettings; change: (value: ApiSettings) => void; image?: boolean; reuseAgnesKey?: () => void
}) {
  const kind = image ? 'image' : 'text'
  const provider = api.provider ?? 'custom'
  const models = providerPreset(kind, provider).models
  const modelList = useId()
  if (hostedStorage) return <p className="muted model-note" role="status">
    {api.serverManaged ? api.model + ' · 服务器托管' : '请到「设置 → 服务器 API Key」配置模型。'}
  </p>
  return <div className="model-settings">
    <div className="form-grid">
      <SelectField label={image ? '图片服务商' : '文字服务商'} value={provider}
        choices={supportedProviders[kind].map(id => [id, providerLabels[id]])}
        onChange={value => change(providerSettings(kind, value as ApiProvider))} />
      <label className="field"><span>{image ? '图片 Model' : 'Model'}</span>
        <input value={api.model} readOnly={api.serverManaged} list={models.length && !api.serverManaged ? modelList : undefined}
          onChange={event => change({ ...api, model: event.target.value })} />
        <datalist id={modelList}>{models.map(model => <option value={model} key={model} />)}</datalist>
      </label>
    </div>
    {api.serverManaged ? <p className="muted model-note" role="status">服务器已配置密钥。刷新或切换服务商后可继续使用。</p> : <>
    <details className="inline-settings" open={provider === 'custom' ? true : undefined}>
      <summary>接口地址{provider !== 'custom' && <small>预设可修改</small>}</summary>
      <Field label={image ? '图片 API Endpoint' : 'API Endpoint'} value={api.endpoint} placeholder="https://your-provider.example/v1"
        onChange={endpoint => change({ ...api, endpoint })} />
    </details>
    <label className="field"><span>{image ? '图片 API Key' : 'API Key'}</span>
      <input type="password" value={api.key} autoComplete="off" onChange={event => change({ ...api, key: event.target.value })} /></label>
    {reuseAgnesKey && <div className="button-row"><button type="button" className="btn compact" onClick={reuseAgnesKey}>使用 Agnes 文字密钥</button></div>}
    <p className="muted model-note">{image && provider === 'agnes' ? '生成 1K 图片并返回内嵌位图（封面与横版背景为 3:2，移动竖版背景为 2:3）。' :
      image ? '使用兼容 Images Generations、返回 b64_json 的模型（横版 1536x1024，移动竖版背景 1024x1536）。' : provider === 'mimo' ?
        '默认使用按量 API 地址。Token Plan 请填写控制台提供的兼容 OpenAI 地址。' : '使用兼容 Chat Completions 的文字模型。'}
      {' '}密钥仅保留在当前页面会话。</p>
    <div className="button-row"><button className="btn compact" type="button" onClick={() => change(providerSettings(kind, provider))}>重置{image ? '图片' : '文字'}接口设置</button></div>
    </>}
  </div>
}
