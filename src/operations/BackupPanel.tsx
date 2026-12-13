import { useEffect, useState } from 'react'
import { Panel } from '../components/fields'
import { download } from '../core/export'
import { readLegacyWorkspace, readWorkspace, replaceWorkspace, saveServerWorkspace, serverSnapshot, type WorkspaceRecords } from '../services/storage'
import { hostedStorage, workspaceStatus } from '../services/server-workspace'
import { backupState, mergeLegacyWorkspace, parseBackup } from './backup'
import { Alert,useAction } from './ui'

export function BackupPanel({ busy }: { busy: boolean }) {
  const action = useAction()
  const [restore,setRestore] = useState<WorkspaceRecords>()
  const [previous,setPrevious] = useState(false)
  const [legacy,setLegacy] = useState<WorkspaceRecords>()
  const [migrated,setMigrated] = useState(false)
  useEffect(() => {
    let active=true
    if (hostedStorage) {
      workspaceStatus().then(value => { if (active) setPrevious(value.recovery) },() => {})
      readLegacyWorkspace().then(value => { if (active) setLegacy(value) },() => {})
    } else readWorkspace(true).then(value => { if (active) setPrevious(Boolean(value)) },() => {})
    return () => { active=false }
  },[])
  async function exportBackup(previous = false) {
    const state = await readWorkspace(previous)
    if (!state) throw new Error('未找到恢复前的服务器副本。')
    const data = backupState(state)
    parseBackup(data)
    download(JSON.stringify(data,null,2),'application/json;charset=utf-8','数字产品工厂-整库备份-'+data.exportedAt.slice(0,10)+'.json')
    action.setMessage('已导出工作台备份。')
  }
  return <Panel title="工作台备份和恢复" description="包含产品、内嵌图片、主题、模板、运营历史和任务模型偏好。API Key 由服务器设置单独管理。">
    <Alert message={action.message} />
    <div className="ops-actions">
      <button className="btn solid" disabled={busy || action.busy} onClick={() => void action.run(() => exportBackup())}>导出整库 JSON</button>
      {previous && <button className="btn" disabled={busy || action.busy} onClick={() => void action.run(() => exportBackup(true))}>导出上次恢复前副本</button>}
      <label className="btn file-label">选择整库备份<input aria-label="选择整库备份" type="file" accept=".json,application/json"
        disabled={busy || action.busy} onChange={event => {
          const file = event.target.files?.[0]
          event.currentTarget.value=''
          setRestore(undefined)
          if (file) void action.run(async () => {
            const validated = parseBackup(JSON.parse(await file.text()))
            setRestore(validated);action.setMessage('备份校验通过。请确认恢复范围。')
          })
        }} /></label>
    </div>
    {hostedStorage && legacy && <div className="ops-stack">
      <p className="ops-muted">此浏览器存在旧工作区。迁移会添加缺少的记录，同一 ID 保留服务器版本。</p>
      <div className="ops-actions">
        <button className="btn" disabled={busy || action.busy || migrated} onClick={() => void action.run(async () => {
          const snapshot = await serverSnapshot()
          await saveServerWorkspace(mergeLegacyWorkspace(snapshot.records,legacy),snapshot)
          setMigrated(true)
          action.setMessage('旧工作区已合并到服务器。重新加载后可查看。')
        })}>合并旧工作区到服务器</button>
        {migrated && <button className="btn" onClick={() => window.location.reload()}>重新加载工作台</button>}
      </div>
    </div>}
    {restore && <div className="ops-stack">
      <p>备份包含 {(restore.products as unknown[]).length} 款产品，将替换当前工作台数据。服务器会保留一份恢复前的副本。</p>
      <button className="btn solid" disabled={busy || action.busy} onClick={() => {
        if (window.confirm('确认使用此备份恢复整库并重新加载页面？')) void action.run(async () => {
          await replaceWorkspace(restore)
          window.location.reload()
        })
      }}>确认恢复整库</button>
    </div>}
    {busy && <p className="ops-muted">请等待生成或保存完成，再导出或恢复。</p>}
  </Panel>
}
