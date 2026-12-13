import { useEffect, useState, type ReactNode } from 'react'
import { AlertCircle, ArrowUpRight, CheckCircle2, Download, FileJson, Shuffle, TriangleAlert } from 'lucide-react'
import { buildProductHtml, download, filename } from '../core/export'
import { randomAnswers, scoreQuiz, type Answers } from '../core/scoring'
import { formatFileSize } from '../operations/graphics'
import type { Issue } from '../core/validation'
import { checkProject } from '../core/qa'
import type { Project } from '../core/project'
import type { Product } from '../core/schema'
import { Panel, SelectField } from './fields'
import { GenerationProgress } from './generation-progress'

type ExportedDownload = { url: string; filename: string; bytes: number }

export function Quality({ product, openIssue, onExport, children }: {
  product: Project
  openIssue: (issue: Issue) => void
  onExport?: () => Promise<{ blob: Blob; filename: string; bytes?: number } | void>
  children?: ReactNode
}) {
  const [checked, setChecked] = useState<{ product: Project; issues: Issue[] }>()
  const [checkError, setCheckError] = useState(false)
  const [run, setRun] = useState(0)
  const [exporting,setExporting] = useState(false)
  const [exportError,setExportError] = useState('')
  const [exported, setExported] = useState<ExportedDownload | null>(null)
  const issues = checked?.product === product ? checked.issues : undefined
  const errorCount = issues?.filter(issue => issue.level === 'error').length ?? 0
  const warningCount = issues?.filter(issue => issue.level === 'warning').length ?? 0
  useEffect(() => {
    setExported(null)
  }, [product])
  useEffect(() => () => {
    if (exported?.url) URL.revokeObjectURL(exported.url)
  }, [exported])
  useEffect(() => {
    let active = true
    const timer = window.setTimeout(() => {
      checkProject(product).then(items => { if (active) setChecked({ product, issues: items }) },
        () => { if (active) setCheckError(true) })
    }, 100)
    return () => { active = false; clearTimeout(timer) }
  }, [product, run])

  return <>
    <Panel title="发布检查">
      <div className="list-heading">
        <span className="quality-count" aria-live="polite">{checkError ? '检查未能完成' : issues ? `${errorCount} 个错误 · ${warningCount} 个警告` : '正在检查…'}</span>
        <button className="btn compact" type="button" onClick={() => { setChecked(undefined); setCheckError(false); setRun(run + 1) }}>重新检查</button>
      </div>
      {issues?.length === 0 && <p className="issue passed"><CheckCircle2 size={18} /> 检查通过，可以导出 HTML。</p>}
      {issues?.map((issue, index) => <button key={index} type="button" className={`issue ${issue.level}`} onClick={() => openIssue(issue)}>
        {issue.level === 'error' ? <AlertCircle size={18} /> : <TriangleAlert size={18} />}<span>{issue.message}</span><ArrowUpRight size={16} />
      </button>)}
    </Panel>
    <Panel title="导出文件" description="HTML 包含播放器和当前配置，下载后可直接用浏览器离线打开。">
      <div className="button-row">
        <button className="btn solid" type="button" disabled={!issues || errorCount > 0 || checkError || exporting} onClick={async () => {
          if (!onExport) {
            const html = buildProductHtml(product)
            const name = filename(product.info.name, 'html')
            download(html, 'text/html;charset=utf-8', name)
            const blob = new Blob([html], { type: 'text/html;charset=utf-8' })
            setExported({ url: URL.createObjectURL(blob), filename: name, bytes: blob.size })
            return
          }
          setExporting(true); setExportError(''); setExported(null)
          try {
            const result = await onExport()
            if (result && result.blob) {
              setExported({ url: URL.createObjectURL(result.blob), filename: result.filename, bytes: result.bytes ?? result.blob.size })
            }
          }
          catch (error) { setExportError((error as Error).message) }
          finally { setExporting(false) }
        }}><Download size={17} />{exporting ? '正在质检并导出…' : '导出 HTML'}</button>
        <button className="btn" type="button" onClick={() => download(JSON.stringify(product, null, 2), 'application/json;charset=utf-8', filename(product.info.name, 'json'))}><FileJson size={17} />备份 JSON</button>
      </div>
      <GenerationProgress
        active={exporting}
        stage="正在质检并生成离线 HTML 文件…"
        estimate="打包内嵌资源与校验通常需 1–10 秒"
        liveRole="none"
      />
      {exported && !exporting && (
        <div className="ops-alert ops-export-ready" data-tone="success">
          <span>已生成「{exported.filename}」（{formatFileSize(exported.bytes)}），如浏览器未自动保存可点击手动下载：</span>
          <a className="btn" href={exported.url} download={exported.filename}><Download size={15} />立即下载 {exported.filename}</a>
        </div>
      )}
      {exportError && <p role="alert">{exportError}</p>}
    </Panel>
    {children}
  </>
}

export function QuizSimulation({ product }: { product: Product }) {
  const [answers, setAnswers] = useState<Answers>({})
  const complete = product.questions.length > 0 && product.questions.every(question => question.options.some(option => option.id === answers[question.id]))
  const simulation = complete ? scoreQuiz(product, answers) : undefined
  return <Panel title="评分模拟器" description="随机生成或逐题选择一组答案，查看各维度与所有结果的匹配分数。">
      <div className="button-row"><button className="btn" type="button" disabled={!product.questions.length} onClick={() => setAnswers(randomAnswers(product))}><Shuffle size={16} />生成随机答案</button></div>
      {simulation && <>
        <div className="sim-dimensions">{product.dimensions.map(dimension => <span key={dimension.id}>{dimension.name} <strong>{simulation.scores[dimension.id].toFixed(1)}</strong></span>)}</div>
        {simulation.ratings.length > 0 ? <ol className="ratings">{simulation.ratings.map((rating, index) => <li key={rating.id}>
          <span>{rating.name || '未命名结果'}{index === 0 && <small>最高匹配</small>}</span><strong>{rating.score.toFixed(1)} / 100</strong>
        </li>)}</ol> : <p className="muted">请先添加一个结果。</p>}
      </>}
      {product.questions.length > 0 && <details className="manual-answers"><summary>查看或调整模拟答案</summary>
        <div className="form-grid">{product.questions.map((question, index) => <SelectField key={question.id} label={`${index + 1}. ${question.title || '未命名题目'}`}
          value={answers[question.id] ?? ''} onChange={id => setAnswers(previous => ({ ...previous, [question.id]: id }))}
          choices={ [['','请选择'], ...question.options.map((option, number): [string,string] => [option.id, option.text || `选项 ${number + 1}`])] } />)}</div>
      </details>}
    </Panel>
}
