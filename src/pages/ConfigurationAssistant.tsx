import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, Clipboard, Download, FileCheck2, Images } from 'lucide-react'
import {
  allSelected, areaData, areas, areaSummary, buildPrompt, extractImplicitSpec, mergeAssistant,
  mergeAssistantSpecs, parseAssistantDraft, recommendEngine, type Area, type Selection,
} from '../core/assistant'
import { engineFor, engineIds, type EngineId } from '../core/engines/registry'
import { download, filename } from '../core/export'
import { missingImageSlots, recommendedImageSlots } from '../core/image-slots'
import { createAnyProject, type Project } from '../core/project'
import { checkProject } from '../core/qa'
import type { Issue } from '../core/validation'
import type { Theme } from '../core/schema'
import type { ApiSettings } from '../services/completion'
import { requestValidatedConfiguration } from '../services/structured-generation'
import { AssistantSpecFields, initialSpecDraft, toAssistantSpec, type SpecDraft } from '../components/assistant-spec'
import { Field, Panel, SelectField } from '../components/fields'
import { GenerationProgress } from '../components/generation-progress'
import { Preview } from '../components/preview'

const groupLabels: Record<EngineId, Record<Area, string>> = {
  quiz: { info: '基础信息', content: '题目与评分维度', results: '结果内容与画像', theme: '视觉主题' },
  story: { info: '基础信息', content: '剧情节点和状态变量', results: '结局内容', theme: '视觉主题' },
  utility: { info: '基础信息', content: '输入字段与公式', results: '结果展示与分类', theme: '视觉主题' },
  party: { info: '基础信息', content: '角色、题库与回合规则', results: '胜负结算文案', theme: '视觉主题' },
  custom: { info: '基础信息', content: '自定义 HTML 代码', results: '产品类别与标记', theme: '视觉主题' },
}
const display = (value: unknown) => JSON.stringify(value, (_, entry) =>
  typeof entry === 'string' && entry.startsWith('data:image/') ? '（本地内嵌图片）' : entry, 2)

export function ConfigurationAssistant({ projects, themes, defaultTheme, api, settings, accept }: {
  projects: Project[]; themes: Theme[]; defaultTheme: Theme; api: ApiSettings; settings: () => void
  accept: (project: Project, target?: Project) => void
}) {
  const [brief, setBrief] = useState('')
  const [engineOverride, setEngineOverride] = useState<EngineId>()
  const engine = engineOverride ?? recommendEngine(brief)
  const [specDraft, setSpecDraft] = useState<SpecDraft>(() => initialSpecDraft(true))
  const [prompt, setPrompt] = useState('')
  const [json, setJson] = useState('')
  const [mode, setMode] = useState<'phone'|'desktop'>('phone')
  const [targetId, setTargetId] = useState('')
  const [selection, setSelection] = useState<Selection>(allSelected)
  const [incoming, setIncoming] = useState<Project>()
  const [initialIssues, setInitialIssues] = useState<Issue[]>([])
  const [verified, setVerified] = useState<{ project: Project; issues: Issue[] }>()
  const [message, setMessage] = useState('')
  const [validating, setValidating] = useState(false)
  const [requesting, setRequesting] = useState(false)
  const [stage, setStage] = useState('')
  const activeRequest = useRef<AbortController>()
  const revision = useRef(0)
  const promptText = useRef<HTMLTextAreaElement>(null)
  const target = projects.find(project => project.id === targetId && project.engineId === incoming?.engineId)
  const empty = useMemo(() => createAnyProject(engine, defaultTheme), [engine, defaultTheme])
  const composed = useMemo(() => incoming ? mergeAssistant(target ?? empty, incoming, selection) : undefined, [incoming, target, empty, selection])
  const effectiveSpec = useMemo(() => mergeAssistantSpecs(extractImplicitSpec(brief), toAssistantSpec(specDraft, engine)), [brief, specDraft, engine])
  const composedMissing = useMemo(() => composed ? missingImageSlots(composed) : [], [composed])
  const composedRecommended = useMemo(() => composed ? recommendedImageSlots(composed) : [], [composed])
  useEffect(() => () => { revision.current += 1; activeRequest.current?.abort() }, [])
  useEffect(() => {
    if (!composed) return
    let active = true
    const task = window.setTimeout(() => {
      checkProject(composed).then(issues => { if (active) setVerified({ project: composed, issues }) }, error => {
        if (active) setVerified({ project: composed, issues: [{ level: 'error', section: 'info', message: (error as Error).message }] })
      })
    }, 60)
    return () => { active = false; clearTimeout(task) }
  }, [composed])
  const current = verified?.project === composed ? verified : undefined
  const enabled = current && selection && Object.values(selection).some(Boolean) && !current.issues.some(issue => issue.level === 'error')
  const validation = initialIssues.length ? initialIssues : current?.issues ?? []
  const labels = groupLabels[engine]
  const updateRequest = () => {
    setPrompt('')
    setIncoming(undefined)
    setInitialIssues([])
    setTargetId('')
    setValidating(false)
    revision.current += 1
    activeRequest.current?.abort()
  }

  async function finishInspect(source: Project, version: number) {
    const issues = await checkProject(source)
    if (version !== revision.current) return
    if (issues.some(issue => issue.level === 'error')) {
      setInitialIssues(issues)
      setMessage('JSON 已解析，请先修复发布检查中的错误。')
      return
    }
    setIncoming(source)
    setTargetId('')
    setSelection(allSelected)
    setMessage('配置校验通过。查看预览和变更后确认写入。')
  }

  async function inspect(text: string) {
    const version = ++revision.current
    setMessage('')
    setIncoming(undefined)
    setInitialIssues([])
    setValidating(true)
    try {
      const source = parseAssistantDraft(text, themes, engine, effectiveSpec)
      await finishInspect(source, version)
    } catch (error) {
      if (version === revision.current) setMessage(error instanceof SyntaxError ? '无法解析 JSON，请粘贴一个完整的 JSON 对象。' : (error as Error).message)
    } finally {
      if (version === revision.current) setValidating(false)
    }
  }

  async function apiGenerate() {
    const controller = new AbortController()
    activeRequest.current?.abort()
    activeRequest.current = controller
    const version = ++revision.current
    setRequesting(true)
    setStage('正在调用 AI 生成产品配置…')
    setMessage('')
    setIncoming(undefined)
    setInitialIssues([])
    const nextPrompt = buildPrompt(brief, engine, themes, effectiveSpec)
    setPrompt(nextPrompt)
    try {
      const source = await requestValidatedConfiguration({
        api,
        prompt: nextPrompt,
        signal: controller.signal,
        repair: '上次返回未通过格式或结构化规格校验。请严格按报错逐项补全（锁定名称、题目数、每题选项数、结果描述字数与指定结果字段），仅返回单个合法 JSON 对象。',
        onRepair: () => setStage('未达格式或规格要求，正在自动修复并重试（1/1）…'),
        parse: raw => {
          setJson(raw)
          return parseAssistantDraft(raw, themes, engine, effectiveSpec)
        },
      })
      if (controller.signal.aborted) return
      setStage('正在校验配置逻辑…')
      await finishInspect(source, version)
    } catch (error) {
      if (controller.signal.aborted) setMessage('已取消生成。')
      else setMessage((error as Error).message)
    } finally {
      if (activeRequest.current === controller) {
        activeRequest.current = undefined
        setRequesting(false)
        setStage('')
      }
    }
  }

  return <main className="dashboard library-screen assistant-screen">
    <header className="dash-header"><div><h1>AI 配置助手</h1>
      <p>描述产品需求，校验生成的配置，再预览并选择要写入的内容。</p></div>
      <button className="btn" type="button" onClick={settings}>API 设置<ArrowUpRight size={16} /></button>
    </header>
    <div className="assistant-grid">
      <div className="library-edit">
        <Panel title="产品需求">
          <Field label="用一句话描述产品" value={brief} multi placeholder="做一则有勇气变量与两个结局的灯塔冒险" onChange={value => {
            setBrief(value); updateRequest()
          }} />
          <SelectField label="生成引擎" value={engineOverride ?? ''} choices={ [['',`自动推荐：${engineFor(recommendEngine(brief)).name}`],
            ...engineIds.map((id): [string,string] => [id,engineFor(id).name])] } onChange={value => {
              setEngineOverride(value ? value as EngineId : undefined); updateRequest()
            }} />
          <AssistantSpecFields
            draft={specDraft}
            onChange={next => { setSpecDraft(next); updateRequest() }}
            engine={engine}
            disabled={requesting}
          />
          <div className="button-row">
            <button className="btn solid" type="button" disabled={!brief.trim() || requesting} onClick={() => setPrompt(buildPrompt(brief, engine, themes, effectiveSpec))}>生成结构化提示词</button>
            <button className="btn" type="button" disabled={!brief.trim() || requesting} onClick={apiGenerate}>
              {requesting ? '正在生成配置…' : '通过 API 生成'}
            </button>
          </div>
          <GenerationProgress
            active={requesting}
            stage={stage}
            estimate="完整结构化配置约需 25–60 秒"
            onCancel={() => activeRequest.current?.abort()}
          />
          {prompt && <div className="assistant-prompt">
            <label className="field"><span>结构化提示词</span><textarea ref={promptText} value={prompt} readOnly rows={6} /></label>
            <button type="button" className="btn compact" onClick={async () => {
              try { await navigator.clipboard.writeText(prompt); setMessage('已复制提示词。') }
              catch { promptText.current?.focus(); promptText.current?.select(); setMessage('已选中提示词，按 Ctrl+C 复制。') }
            }}><Clipboard size={15} />复制提示词</button>
          </div>}
        </Panel>
        <Panel title="配置 JSON" description="粘贴外部 AI 返回的 JSON，或使用上面的可选接口生成。">
          <Field label="生成的 JSON" value={json} multi onChange={value => {
            revision.current += 1
            activeRequest.current?.abort()
            setJson(value); setIncoming(undefined); setInitialIssues([]); setValidating(false); setMessage('')
          }} />
          <div className="button-row"><button type="button" className="btn solid" disabled={!json.trim() || validating || requesting}
            onClick={() => inspect(json)}><FileCheck2 size={17} />{validating ? '正在校验…' : '校验并预览'}</button></div>
          {message && <p className="library-status copy-text" role="status">{message}</p>}
          {initialIssues.length > 0 && <ul className="assistant-issues">{initialIssues.map((issue,index) => <li className={issue.level} key={index}>{issue.message}</li>)}</ul>}
        </Panel>
        {incoming && composed && <Panel title="核对变更">
          <SelectField label="写入目标" value={targetId} choices={ [['','创建新产品'], ...projects.filter(item => item.engineId === engine).map((item): [string,string] => [item.id,item.info.name])] }
            onChange={setTargetId} />
          <div className="change-list">{areas.map(area => {
            const before = target ?? empty
            const unchanged = display(areaData(before,area)) === display(areaData(incoming,area))
            return <section key={area}>
              <label className="check-label"><input type="checkbox" checked={selection[area]} onChange={event => {
                const checked = event.target.checked
                setSelection(current => ({ ...current, [area]: checked }))
              }} />{labels[area]}</label>
              <p>{unchanged ? '无变化' : `${areaSummary(before,area)} → ${areaSummary(incoming,area)}`}</p>
              {!unchanged && <details><summary>查看差异</summary><div className="diff-grid"><pre aria-label="现有配置">{display(areaData(before,area))}</pre>
                <pre aria-label="生成配置">{display(areaData(incoming,area))}</pre></div></details>}
            </section>
          })}</div>
          {validation.length > 0 && <ul className="assistant-issues">{validation.map((issue,index) => <li className={issue.level} key={index}>{issue.message}</li>)}</ul>}
          {!current && <p className="muted" role="status">正在复核所选内容…</p>}
          {current && composedMissing.length > 0 && (
            <p className="assistant-image-hint">
              <Images size={15} aria-hidden="true" />
              <span>当前草稿尚有 {composedMissing.length} 个空白配图位（智能推荐补图 {composedRecommended.length} 张）：确认创建后可在「基础信息 → AI 批量补图」一键补全，也可直接使用纯文字版导出。</span>
            </p>
          )}
          <div className="button-row">
            <button type="button" className="btn solid" disabled={!enabled} onClick={() => {
              try { accept(composed, target) } catch (error) { setMessage((error as Error).message) }
            }}>{target ? '确认写入现有产品' : '确认创建产品'}</button>
            <button type="button" className="btn" disabled={!enabled} onClick={() =>
              download(JSON.stringify(composed,null,2), 'application/json', filename(composed.info.name,'json'))}><Download size={16} />下载配置 JSON</button>
          </div>
        </Panel>}
      </div>
      <div className="library-preview assistant-preview">
        {composed && !current?.issues.some(issue => issue.level === 'error') ? <Preview product={composed} mode={mode} setMode={setMode} pages /> :
          <Panel title="产品预览" description="通过校验的配置会在这里加载实际播放器。"><p className="muted">验证后即可检查故事路线、答题流程或计算结果。</p></Panel>}
      </div>
    </div>
  </main>
}
