import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Layers2 } from 'lucide-react'
import { ServerCredentials } from '../components/server-credentials'
import { Panel } from '../components/fields'
import { workspaceLogin, workspaceReadyOnLoad, workspaceStatus } from '../services/server-workspace'
import { readLegacyWorkspace, saveServerWorkspace, serverSnapshot } from '../services/storage'
import { backupState, parseBackup } from './backup'

export function ServerStart({ children }: { children:(notice:string)=>ReactNode }) {
  const [stage,setStage] = useState<'loading'|'login'|'setup'|'ready'|'failed'>(workspaceReadyOnLoad ? 'ready' : 'loading')
  const [notice,setNotice] = useState('')
  const [password,setPassword] = useState('')
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  useEffect(() => {
    if (workspaceReadyOnLoad) return
    let active=true
    async function start() {
      try {
        const status = await workspaceStatus()
        if (!active) return
        if (status.setupRequired) { setStage('setup');return }
        if (!status.authenticated) { setStage('login');return }
        if (status.empty) {
          try {
            const legacy = await readLegacyWorkspace()
            const snapshot = legacy && await serverSnapshot()
            if (legacy && snapshot && !Object.keys(snapshot.records).length) {
              await saveServerWorkspace(parseBackup(backupState(legacy)),snapshot)
              if (active) setNotice('已保存当前浏览器的旧工作区到服务器。')
            }
          } catch {
            if (active) setNotice('旧数据未能自动迁移。可在设置中重试迁移。')
          }
        }
        if (active) setStage('ready')
      } catch { if (active) setStage('failed') }
    }
    void start()
    return () => { active=false }
  },[])
  async function login(event:FormEvent) {
    event.preventDefault()
    setError('');setBusy(true)
    try { await workspaceLogin(password);window.location.reload() }
    catch (cause) { setError((cause as Error).message);setBusy(false) }
  }
  if (stage === 'ready') return children(notice)
  return <main className="ops-main workspace-login">
    <header className="workspace-login-heading"><span className="brand-mark"><Layers2 size={18} aria-hidden="true" /></span><h1>数字产品工厂 <span>V3</span></h1></header>
    {stage === 'login' && <Panel title="登录工作台"><form className="ops-stack" onSubmit={login}>
      <label className="field"><span>用户名</span><input autoComplete="username" name="username" value="admin" readOnly /></label>
      <label className="field"><span>密码</span><input autoComplete="current-password" name="password" type="password" required value={password}
        onChange={event => setPassword(event.target.value)} /></label>
      <button className="btn solid" disabled={busy}>{busy ? '正在登录…' : '登录'}</button>
      {error && <p className="error-text" role="alert">{error}</p>}
    </form></Panel>}
    {stage === 'setup' && <ServerCredentials initializing onSaved={async () => window.location.reload()} />}
    {stage === 'loading' && <p role="status">正在连接服务器工作区…</p>}
    {stage === 'failed' && <><p role="alert">无法读取服务器工作区。</p><button className="btn" onClick={() => window.location.reload()}>重新加载</button></>}
  </main>
}
