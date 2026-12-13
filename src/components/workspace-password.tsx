import { useState, type FormEvent } from 'react'
import { Panel } from './fields'
import { changeWorkspacePassword } from '../services/server-workspace'

export function WorkspacePassword() {
  const [current,setCurrent] = useState('')
  const [password,setPassword] = useState('')
  const [confirmation,setConfirmation] = useState('')
  const [saving,setSaving] = useState(false)
  const [error,setError] = useState('')
  const [saved,setSaved] = useState(false)

  async function submit(event:FormEvent) {
    event.preventDefault()
    if (saving) return
    setSaved(false);setError('')
    if (password !== confirmation) { setError('两次输入的新密码不一致。');return }
    setSaving(true)
    try {
      await changeWorkspacePassword(current,password)
      setCurrent('');setPassword('');setConfirmation('')
      setSaved(true)
    } catch (cause) { setError((cause as Error).message) }
    finally { setSaving(false) }
  }

  return <Panel title="修改密码" description="新密码至少 8 位。修改后，其他设备需要重新登录。">
    <form className="ops-stack" onSubmit={submit}>
      <div className="ops-fields">
        <label className="field"><span>当前密码</span><input type="password" autoComplete="current-password" required maxLength={128}
          disabled={saving} value={current} onChange={event => setCurrent(event.target.value)} /></label>
        <label className="field"><span>新密码</span><input type="password" autoComplete="new-password" required minLength={8} maxLength={128}
          disabled={saving} value={password} onChange={event => setPassword(event.target.value)} /></label>
        <label className="field"><span>确认新密码</span><input type="password" autoComplete="new-password" required minLength={8} maxLength={128}
          disabled={saving} value={confirmation} onChange={event => setConfirmation(event.target.value)} /></label>
      </div>
      <div className="button-row"><button className="btn solid" disabled={saving || !current || !password || !confirmation}>
        {saving ? '正在保存…' : '保存新密码'}
      </button></div>
      {error && <p className="error-text" role="alert">{error}</p>}
      {saved && <p role="status">密码已更新。</p>}
    </form>
  </Panel>
}
