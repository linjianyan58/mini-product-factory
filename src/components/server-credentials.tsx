import { useEffect, useState, type FormEvent } from 'react'
import { Panel } from '../components/fields'
import { loadCredentialSettings, saveCredentialSettings, type CredentialField, type CredentialSettings } from '../services/server-models'

const fields: Record<CredentialField,string> = {
  agnes:'Agnes API Key',agnesImage:'Agnes 图片 API Key',deepseek:'DeepSeek API Key',mimo:'小米 MiMo API Key',
}
export function ServerCredentials({ onSaved, initializing = false }: { onSaved: () => Promise<void>; initializing?:boolean }) {
  const [settings,setSettings] = useState<CredentialSettings>()
  const [keys,setKeys] = useState<Partial<Record<CredentialField,string>>>({})
  const [setupCode,setSetupCode] = useState('')
  const [password,setPassword] = useState('')
  const [busy,setBusy] = useState(false)
  const [message,setMessage] = useState('')
  const [error,setError] = useState('')
  const [signIn,setSignIn] = useState(false)
  useEffect(() => {
    const request = new AbortController()
    loadCredentialSettings(request.signal).then(setSettings,() => {})
    return () => request.abort()
  },[])
  if (!settings) return null

  async function submit(event:FormEvent) {
    event.preventDefault()
    if (busy) return
    setError('');setMessage('');setBusy(true)
    try {
      const result = await saveCredentialSettings({ keys:Object.fromEntries(Object.entries(keys)
        .filter(([,value]) => value.trim()).map(([name,value]) => [name,value.trim()])),
        ...(settings!.setupRequired && { setupCode:setupCode.trim(),password }) })
      setSettings(result);setKeys({});setSetupCode('');setPassword('')
      setSignIn(result.signInRequired === true)
      if (result.signInRequired) setMessage(initializing ? '工作台已启用。请使用刚设置的密码登录。' : 'API Key 已保存在服务器。请用刚设置的密码登录工作台。')
      else {
        setMessage('API Key 已保存到服务器并生效。')
        await onSaved()
      }
    } catch (cause) { setError((cause as Error).message) }
    finally { setBusy(false) }
  }
  return <Panel title={initializing ? '初始化工作台' : '服务器 API Key'}
    description={initializing ? '登录后会从服务器读取并保存工作区，API Key 可稍后配置。' : '保存后，新请求使用服务器上的密钥。已配置的字段留空即可保留原值。'}>
    {settings.setupRequired && <p className="muted">首次启用需要服务器初始化码。保存后以 <strong>{settings.user}</strong> 和下面设置的密码登录工作台。</p>}
    <form className="ops-stack" onSubmit={submit} autoComplete="off">
      {!initializing && <div className="form-grid">
        {(Object.keys(fields) as CredentialField[]).map(field => <label className="field" key={field}>
          <span>{fields[field]}</span><input type="password" autoComplete="off" spellCheck={false} value={keys[field] ?? ''}
            disabled={busy || signIn} placeholder={settings.configured[field] ? '已配置 · 填新密钥可替换' : '未配置'}
            onChange={event => setKeys(previous => ({ ...previous,[field]:event.target.value }))} />
        </label>)}
      </div>}
      {!initializing && <small className="muted">Agnes 图片密钥留空时会使用 Agnes 文字密钥。</small>}
      {settings.setupRequired && <div className="form-grid">
        <label className="field"><span>服务器初始化码</span><input type="password" value={setupCode} autoComplete="off" required disabled={busy} onChange={event => setSetupCode(event.target.value)} /></label>
        <label className="field"><span>工作台登录密码</span><input type="password" value={password} autoComplete="new-password" minLength={initializing ? 8 : 12} required disabled={busy}
          onChange={event => setPassword(event.target.value)} /><small>至少 {initializing ? 8 : 12} 位</small></label>
      </div>}
      <div className="button-row">
        {signIn ? <button className="btn solid" type="button" onClick={() => window.location.reload()}>登录工作台</button> :
          <button className="btn solid" type="submit" disabled={busy || !initializing && !Object.values(keys).some(key => key.trim())}>{busy ? '正在保存…' : initializing ? '启用服务器工作台' : '保存到服务器'}</button>}
      </div>
      {message && <p role="status">{message}</p>}
      {error && <p className="error-text" role="alert">{error}</p>}
    </form>
  </Panel>
}
