import { useEffect, useState } from 'react'
import { Panel, SelectField } from '../components/fields'
import { download, filename } from '../core/export'
import type { Project } from '../core/project'
import type { Report } from './model'
import { fingerprint, hasErrors } from './quality-lab'
import { Alert, engineNames, OpsMain, Toggle, useAction } from './ui'
import type { OpsPage } from './workspace'

const statusLabels = { passed:'通过',warning:'警告',error:'失败',skipped:'已跳过' }
export function reportStatus(report?: Report) {
  return !report ? '未检查' : hasErrors(report) ? '检查失败' : report.checks.some(check => check.status === 'warning') ? '存在警告' : '通过'
}
const count = (report: Report | undefined, status: string) => report?.checks.filter(check => check.status === status).length ?? 0
export function QualityPage({ ops,products,open,initial,inspect,ai }: OpsPage & {
  initial: string[]; inspect: (product: Project) => Promise<Report>; ai: (productId:string,focus:string) => void
}) {
  const [selected,setSelected] = useState(initial)
  const [current,setCurrent] = useState('')
  const [reportId,setReportId] = useState('')
  const [running,setRunning] = useState('')
  const [hashes,setHashes] = useState<Record<string,string>>({})
  const action = useAction()
  const reports = ops.value.reports
  const latest = new Map(reports.map(report => [report.productId,report]))
  useEffect(() => {
    let active = true
    Promise.all(products.map(async p => [p.id,await fingerprint(p)])).then(result => {
      if (active) setHashes(Object.fromEntries(result))
    }, () => {})
    return () => { active = false }
  },[products])
  const product = products.find(p => p.id === current) ?? products.find(p => p.id === selected[0]) ?? products[0]
  const history = reports.filter(report => report.productId === product?.id).slice().reverse()
  const report = history.find(entry => entry.id === reportId) ?? history[0]
  async function execute(items: Project[]) {
    const failures: string[] = []
    try {
      for (const item of items) {
        setRunning(item.id); setCurrent(item.id); setReportId('')
        try { await inspect(item) }
        catch (error) { failures.push(item.info.name + ' · ' + (error as Error).message) }
      }
      action.setMessage('已完成 ' + (items.length-failures.length) + '/' + items.length + ' 份报告。' + (failures.length ? '\n' + failures.join('\n') : ''))
    } finally { setRunning('') }
  }
  const waiting = ops.status === 'loading'
  return <OpsMain title="QA 实验室" subtitle="运行引擎规则、资源检查与真实播放器用例，保留每次检查报告。">
    <Alert message={action.message} />
    <Panel title="产品检查">
      {waiting && <p className="ops-muted" role="status">正在同步历史 QA 报告…</p>}
      <div className="ops-actions"><Toggle label="全选产品" checked={products.length > 0 && products.every(item => selected.includes(item.id))}
        onChange={enabled => setSelected(enabled ? products.map(item => item.id) : [])} />
        <button className="btn solid" disabled={waiting || ops.status === 'unavailable' || action.busy || !products.some(item => selected.includes(item.id))} onClick={() =>
          void action.run(() => execute(products.filter(p => selected.includes(p.id))))}>运行选中的 QA</button></div>
      <div className="ops-table"><table><thead><tr><th>产品</th><th>引擎</th><th>最近检查</th><th>状态</th><th>错误 / 警告</th><th>覆盖</th><th>操作</th></tr></thead>
        <tbody>{products.map(item => {
          const last = latest.get(item.id)
          const stale = last && hashes[item.id] && last.projectFingerprint !== hashes[item.id]
          const label = running === item.id ? '检查中' : waiting ? '同步中' : stale ? '配置已变化' : reportStatus(last)
          const tone = running === item.id || waiting ? 'running' : stale ? 'warning' : !last ? 'idle' :
            hasErrors(last) ? 'error' : last.checks.some(check => check.status === 'warning') ? 'warning' : 'passed'
          return <tr key={item.id}><td><Toggle label={item.info.name || '未命名产品'} checked={selected.includes(item.id)}
            onChange={enabled => setSelected(ids => enabled ? [...ids,item.id] : ids.filter(id => id !== item.id))} /></td>
            <td>{engineNames[item.engineId]}</td><td>{last ? new Date(last.createdAt).toLocaleString() : '—'}</td>
            <td><span className="ops-status-pill" data-tone={tone}>{label}</span></td>
            <td>{last ? count(last,'error') + ' / ' + count(last,'warning') : '—'}</td>
            <td>{last ? last.checks.filter(check => check.status !== 'skipped').length + ' 项' : '—'}</td>
            <td><div className="ops-actions"><button className="btn compact" disabled={waiting || ops.status === 'unavailable' || action.busy} onClick={() => void action.run(() => execute([item]))}>运行 QA</button>
              <button className="btn compact" onClick={() => { setCurrent(item.id); setReportId('') }}>查看报告</button></div></td></tr>
        })}</tbody></table></div>
    </Panel>
    {product && <Panel title={'检查报告 · ' + product.info.name}>
      <SelectField label="历史报告" choices={history.length ? history.map(entry => [entry.id,new Date(entry.createdAt).toLocaleString() + ' · ' + reportStatus(entry)]) : [['','暂无报告']]}
        value={report?.id ?? ''} onChange={setReportId} />
      <div className="ops-actions"><button className="btn" onClick={() => open(product.id)}>打开编辑器</button>
        <button className="btn" onClick={() => ai(product.id,(report?.checks ?? []).filter(check => check.status === 'error' || check.status === 'warning')
          .slice(0,8).map(check => check.details).join('\n'))}>前往局部优化</button>
        {report && <button className="btn" onClick={() => download(JSON.stringify(report,null,2),'application/json',filename(product.info.name+'-QA','json'))}>导出 QA 报告</button>}</div>
      {report && <div className="ops-stack">{report.checks.map((check,index) => <details key={index} className={`ops-check ops-check-${check.status}`}>
        <summary>{statusLabels[check.status]} · {check.name}</summary><p>{check.details}</p>
        {check.reproduction && <p><strong>复现</strong>　{check.reproduction}</p>}
        {check.impact && <p><strong>影响</strong>　{check.impact}</p>}
        {check.fix && <p><strong>建议</strong>　{check.fix}</p>}
      </details>)}</div>}
    </Panel>}
  </OpsMain>
}
