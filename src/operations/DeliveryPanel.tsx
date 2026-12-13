import { useEffect, useMemo, useRef, useState } from 'react'
import { Download, ExternalLink, Upload } from 'lucide-react'
import { Field, Panel, SelectField } from '../components/fields'
import { GenerationProgress } from '../components/generation-progress'
import { downloadBlob } from '../core/export'
import type { Project } from '../core/project'
import { runtimeProduct } from '../core/project'
import { uploadProductBuyerHtml } from '../services/live-ops'
import { hostedStorage } from '../services/server-workspace'
import { packagePreview, recoverRelease, snapshot } from './delivery'
import { differences } from './diff'
import { formatFileSize } from './graphics'
import { now, type Release, type Snapshot } from './model'
import { Changes } from './OptimizationPage'
import { reportStatus } from './QualityPage'
import { Alert, requireSaved, useAction } from './ui'
import type { OpsStore } from './workspace'

type DeliveryExport = { url: string; filename: string; bytes: number }

export function DeliveryPanel({ product,ops,publish,restore,marketing,qa }: {
  product: Project
  ops: OpsStore
  publish: (product:Project,kind:Release['kind'],version?:Snapshot) => Promise<{ blob: Blob; filename: string; bytes: number; autoListed?: boolean } | void>
  restore: (before:Project,after:Project) => Promise<void>
  marketing: () => void
  qa: () => void
}) {
  const [name,setName] = useState('')
  const [notes,setNotes] = useState('')
  const [selected,setSelected] = useState('')
  const [against,setAgainst] = useState('')
  const [compare,setCompare] = useState(false)
  const [exportStage, setExportStage] = useState('')
  const [exported, setExported] = useState<DeliveryExport | null>(null)
  const uploadInputRef = useRef<HTMLInputElement>(null)
  const action = useAction()
  useEffect(() => {
    setExported(null)
  }, [product.id])
  useEffect(() => () => {
    if (exported?.url) URL.revokeObjectURL(exported.url)
  }, [exported])
  async function runExport(kind: Release['kind'], target: Project, snap: Snapshot | undefined, successMessage: string) {
    setExportStage(kind === 'package' ? '正在执行 QA 校验并打包卖家 ZIP…' : '正在执行 QA 校验并生成买家 HTML…')
    setExported(null)
    try {
      const result = await publish(target, kind, snap)
      if (result && result.blob) {
        setExported({ url: URL.createObjectURL(result.blob), filename: result.filename, bytes: result.bytes ?? result.blob.size })
      }
      action.setMessage(result?.autoListed ? `${successMessage.replace(/。$/, '')}，并已同步上架至展示馆（默认 ¥0.99）。` : successMessage)
    } finally {
      setExportStage('')
    }
  }
  const versions = ops.value.versions.filter(item => item.productId === product.id).slice().reverse()
  const releases = ops.value.releases.filter(item => item.productId === product.id).slice().reverse()
  const version = versions.find(item => item.id === selected)
  const reference = versions.find(item => item.id === against)
  const base = version?.snapshot ?? product
  const other = reference?.snapshot ?? product
  const pack = ops.value.marketing[product.id]
  const preview = useMemo(() => packagePreview(base,pack),[base,pack])
  const asDiff = (project: Project) => ({ ...runtimeProduct<Project['config']>(project),coverPrompt:project.coverPrompt })
  const choices: [string,string][] = [['','当前编辑内容'],...versions.map((v):[string,string] => [v.id,v.name+' · '+new Date(v.createdAt).toLocaleString()])]
  return <>
    <Alert message={action.message} />
    {ops.hydratingProducts?.has(product.id) && <p className="ops-muted" role="status">正在同步历史版本与营销资料…</p>}
    <Panel title="版本快照" description="可随时比较或恢复。正式导出会关联一份快照。">
      <div className="ops-fields"><Field label="版本名称" value={name} onChange={setName} placeholder="例如 V1.2" />
        <Field label="版本说明" value={notes} onChange={setNotes} multi /></div>
      <button className="btn solid" disabled={action.busy} onClick={() => void action.run(async () => {
        const next = snapshot(product,name,notes)
        requireSaved(await ops.update(value => ({ ...value,versions:[...value.versions,next] })), ops.lastError)
        setSelected(next.id);setName('');setNotes('');action.setMessage('版本快照已保存。')
      })}>保存版本快照</button>
      <div className="ops-fields"><SelectField label="选定版本" value={selected} choices={choices} onChange={value => { setSelected(value);setCompare(false) }} />
        <SelectField label="对比版本" value={against} choices={choices} onChange={value => { setAgainst(value);setCompare(false) }} /></div>
      {version && <p>{version.notes || '此版本没有附加说明。'}</p>}
      <div className="ops-actions"><button className="btn" disabled={selected === against} onClick={() => setCompare(!compare)}>{compare ? '收起差异' : '比较版本'}</button>
        <button className="btn" disabled={!version || action.busy} onClick={() => {
          if (!version || !window.confirm('恢复选定版本到当前草稿？恢复前会保存当前内容的快照。')) return
          void action.run(async () => {
            await restore(product,{ ...version.snapshot,status:'draft',updatedAt:now() })
            action.setMessage('已恢复历史版本，恢复前的内容也已保存。')
          })
        }}>恢复历史版本</button></div>
      {compare && <Changes items={differences(asDiff(other),asDiff(base))} />}
    </Panel>
    <Panel title="商品交付" description="买家文件为可离线打开的独立 HTML。卖家 ZIP 另含商品资料、备份和 QA 报告。">
      <p><strong>交付版本</strong>　{version?.name ?? '当前编辑内容'}</p>
      <div className="ops-actions">
        <button className="btn" onClick={qa}>打开 QA 实验室</button>
        <button className="btn" onClick={marketing}>编辑营销素材</button>
        <button className="btn solid" disabled={action.busy} onClick={() => void action.run(() =>
          runExport('html', base, version, '买家 HTML 已导出，发布记录已保存。'))}>导出买家 HTML</button>
        {hostedStorage && <>
          <input
            ref={uploadInputRef}
            type="file"
            accept=".html,.htm,text/html"
            style={{ display: 'none' }}
            onChange={event => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (!file) return
              void action.run(async () => {
                const html = await file.text()
                const res = await uploadProductBuyerHtml(product.id, file.name, html)
                action.setMessage(`已上传最新买家 HTML「${res.filename}」（${formatFileSize(res.bytes)}），线上用户与分享链接已同步生效。`)
              })
            }}
          />
          <button type="button" className="btn" disabled={action.busy} onClick={() => uploadInputRef.current?.click()}>
            <Upload size={14} />上传最新买家 HTML
          </button>
          <a className="btn" href={`/play/${encodeURIComponent(product.id)}`} target="_blank" rel="noopener noreferrer">
            <ExternalLink size={14} />在线预览
          </a>
        </>}
      </div>
      <details><summary>预览卖家 ZIP 内容</summary><div className="ops-stack">
        <p>共 {preview.entries.length} 个文件 · 预计总大小 {formatFileSize(preview.totalBytes)}（买家 HTML {new Intl.NumberFormat('zh').format(preview.htmlBytes)} 字节）</p>
        {preview.warnings.length > 0 && <ul>{preview.warnings.map(warning => <li key={warning}>{warning}</li>)}</ul>}
        <div className="ops-table">
          <table>
            <thead><tr><th>ZIP 内文件路径</th><th>文件用途</th><th>预计大小</th></tr></thead>
            <tbody>{preview.entries.map(entry => <tr key={entry.path}>
              <td><code>{entry.path}</code></td>
              <td>{entry.label}</td>
              <td>{formatFileSize(entry.bytes)}</td>
            </tr>)}</tbody>
          </table>
        </div>
        <button className="btn solid" disabled={action.busy} onClick={() => void action.run(() =>
          runExport('package', base, version, '卖家 ZIP 已导出，发布记录已保存。'))}>导出卖家 ZIP</button>
      </div></details>
      <GenerationProgress
        active={Boolean(exportStage)}
        stage={exportStage}
        estimate="含自动 QA 校验与文件打包，通常需 1–15 秒"
        liveRole="none"
      />
      {exported && !exportStage && (
        <div className="ops-alert ops-export-ready" data-tone="success">
          <span>已生成「{exported.filename}」（{formatFileSize(exported.bytes)}），如浏览器未自动保存可手动下载：</span>
          <a className="btn" href={exported.url} download={exported.filename}><Download size={15} />立即下载 {exported.filename}</a>
        </div>
      )}
    </Panel>
    <Panel title="导出记录">
      {!releases.length && <p className="ops-muted">正式导出后会在此显示文件和校验记录。</p>}
      {releases.map(release => {
        const from = versions.find(item => item.id === release.versionId)
        return <details key={release.id}><summary>{release.filename} · {new Date(release.createdAt).toLocaleString()}</summary>
          <div className="ops-stack"><p>{from?.snapshot.info.name} · {from?.name} · {from?.snapshot.engineId} · {new Intl.NumberFormat('zh').format(release.bytes)} 字节 · {reportStatus(ops.value.reports.find(item => item.id === release.reportId))}</p>
            <p className="ops-checksum">SHA-256　{release.sha256}</p>
            <div className="ops-actions"><button className="btn" disabled={action.busy} onClick={() => void action.run(async () =>
              downloadBlob(await recoverRelease(release),release.filename))}>重新下载原文件</button>
              {from && <button className="btn" disabled={action.busy} onClick={() => void action.run(async () => {
                await publish(from.snapshot,release.kind,from);action.setMessage('已重新构建交付文件。')
              })}>从该版重新构建</button>}</div>
          </div>
        </details>
      })}
    </Panel>
  </>
}
