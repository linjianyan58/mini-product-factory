import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, BookOpen, Calculator, Clipboard, Code2, Dices, Layers3, ListChecks, WandSparkles } from 'lucide-react'
import { buildCreationPrompt, extractImplicitSpec, mergeAssistantSpecs } from '../core/assistant'
import { engineFor, engineIds, type EngineId } from '../core/engines/registry'
import type { Project } from '../core/project'
import type { Theme } from '../core/schema'
import { modelConfigured, type ApiSettings } from '../services/completion'
import { generateProject, validateGeneratedProject } from '../services/product-generation'
import { AssistantSpecFields, initialSpecDraft, toAssistantSpec, type SpecDraft } from '../components/assistant-spec'
import { SelectField } from '../components/fields'
import { GenerationProgress } from '../components/generation-progress'
import { ModelSettings } from '../components/model-settings'

const icons = { quiz: ListChecks, story: BookOpen, utility: Calculator, party: Dices, custom: Code2 }
const labels = { quiz: '新建测试', story: '新建剧情', utility: '新建工具', party: '新建聚会游戏', custom: '空白模板 / 自定义代码' }
const examples = [
  { label: '东方茶道人格测评', brief: '做一个东方茶道人格测评，通过 8 道生活情境题匹配用户的专属茶席气质与四维风味光谱。' },
  { label: '雾港灯塔互动故事', brief: '做一个雾港灯塔互动故事，玩家在暴雨夜做选择，勇气与线索值决定能否点亮灯塔并解锁不同结局。' },
  { label: '自由职业报价计算器', brief: '做一个自由职业报价计算器，输入工时、成本与目标利润率，自动算出建议报价与收益拆解。' },
] as const

export function CreateProduct({ create, templates, themes, api, changeApi, addDraft }: {
  create: (id: EngineId) => void; templates: () => void; themes: Theme[]; api: ApiSettings
  changeApi: (api: ApiSettings) => void; addDraft: (project: Project) => void
}) {
  const [brief, setBrief] = useState('')
  const [preferred, setPreferred] = useState<EngineId>()
  const [specDraft, setSpecDraft] = useState<SpecDraft>(() => initialSpecDraft(false))
  const [external, setExternal] = useState('')
  const [phase, setPhase] = useState('')
  const [error, setError] = useState('')
  const [copyNotice, setCopyNotice] = useState('')
  const request = useRef<AbortController>()
  const settings = useRef<HTMLDetailsElement>(null)
  const promptInput = useRef<HTMLTextAreaElement>(null)
  const [showPrompt, setShowPrompt] = useState(false)
  const configured = modelConfigured(api)
  const explicitSpec = useMemo(() => toAssistantSpec(specDraft, preferred), [specDraft, preferred])
  const effectiveSpec = useMemo(() => mergeAssistantSpecs(extractImplicitSpec(brief), explicitSpec), [brief, explicitSpec])
  useEffect(() => () => request.current?.abort(), [])

  async function generate(pasted = false) {
    if (request.current || (pasted ? !external.trim() : !brief.trim())) return
    setError('')
    if (!pasted && !configured) {
      if (settings.current) {
        settings.current.open = true
        settings.current.querySelector('input')?.focus()
      }
      return
    }
    const controller = new AbortController()
    request.current = controller
    setPhase(pasted ? '正在校验配置…' : '正在生成方案和封面提示词…')
    try {
      const draft = pasted ? await validateGeneratedProject(external, themes, preferred, brief, effectiveSpec) :
        await generateProject({ api, brief, themes, preferred, spec: explicitSpec, signal: controller.signal,
          onRepair: () => setPhase('正在根据校验结果修正方案（1/1）…') })
      if (!controller.signal.aborted) addDraft(draft)
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof SyntaxError ? '请粘贴一个完整的 JSON 对象。' : (cause as Error).message)
    } finally {
      if (request.current === controller) { request.current = undefined; setPhase('') }
    }
  }

  const showExternalPrompt = showPrompt && brief.trim()
  const externalPrompt = showExternalPrompt ? buildCreationPrompt(brief, themes, preferred, effectiveSpec) : ''
  return <main className="dashboard creation">
    <header className="dash-header"><div><h1>新建产品</h1><p>描述你想做的产品，生成后直接进入工作台修改。</p></div></header>
    <div className="creation-layout">
      <section className="creation-brief" aria-labelledby="creation-brief-heading">
        <h2 id="creation-brief-heading">用 AI 生成产品草稿</h2>
        <form className="creation-form" onSubmit={event => { event.preventDefault(); void generate() }}>
          <label className="field"><span>用一句话描述产品</span><textarea value={brief} rows={3} maxLength={2000} disabled={Boolean(phase)}
            placeholder="例如：做一个雾港灯塔互动故事，玩家的勇气值决定能否点亮灯塔。"
            onChange={event => setBrief(event.target.value)} /></label>
          <div className="creation-examples" aria-label="快捷灵感示例">
            <span>试试示例：</span>
            {examples.map(item => <button type="button" key={item.label} className="creation-chip" disabled={Boolean(phase)}
              onClick={() => { setBrief(item.brief); setError('') }}>{item.label}</button>)}
          </div>
          <div className="creation-controls">
            <SelectField label="产品引擎" value={preferred ?? ''} disabled={Boolean(phase)} choices={ [['','让 AI 选择'], ...engineIds.map((id): [string,string] => [id,engineFor(id).name])] }
              onChange={value => setPreferred(value ? value as EngineId : undefined)} />
            <div className="button-row">
              <button type="submit" className="btn solid" disabled={!brief.trim() || Boolean(phase)}><WandSparkles size={17} />生成并填充产品</button>
              {phase && <button className="btn" type="button" onClick={() => request.current?.abort()}>取消生成</button>}
            </div>
          </div>
          <details className="inline-settings">
            <summary>结构化规格约束 <small>选填 · 锁定名称 / 选项数 / 字数 / 结果字段</small></summary>
            <div>
              <AssistantSpecFields
                draft={specDraft}
                onChange={setSpecDraft}
                engine={preferred}
                disabled={Boolean(phase)}
              />
            </div>
          </details>
        </form>
        <GenerationProgress
          active={Boolean(phase)}
          stage={phase}
          estimate="完整配置约需 25–60 秒"
        />
        {error && <p className="model-note error-text" role="alert">{error}</p>}
        <details className="inline-settings" ref={settings}>
          <summary>文字模型设置 <small>{configured ? '已配置' : '待配置'}</small></summary>
          <ModelSettings api={api} change={changeApi} />
        </details>
        <details className="inline-settings">
          <summary>使用外部 AI 或已有配置 JSON</summary>
          <div className="creation-external">
            <div className="button-row">
              <button type="button" className="btn compact" disabled={!brief.trim()} onClick={async () => {
                setShowPrompt(true)
                try { await navigator.clipboard.writeText(buildCreationPrompt(brief, themes, preferred, effectiveSpec)); setCopyNotice('提示词已复制。') }
                catch { promptInput.current?.focus(); promptInput.current?.select(); setCopyNotice('可在下方选中并复制提示词。') }
              }}><Clipboard size={15} />复制产品生成提示词</button>
            </div>
            {externalPrompt && <label className="field"><span>产品生成提示词</span><textarea ref={promptInput} readOnly value={externalPrompt} rows={4} /></label>}
            {copyNotice && <p className="model-note muted" role="status">{copyNotice}</p>}
            <label className="field"><span>生成的配置 JSON</span><textarea rows={3} value={external} disabled={Boolean(phase)}
              placeholder="粘贴外部 AI 返回的配置" onChange={event => setExternal(event.target.value)} /></label>
            <div className="button-row"><button type="button" className="btn compact" disabled={!external.trim() || Boolean(phase)}
              onClick={() => void generate(true)}>校验并填充产品</button></div>
          </div>
        </details>
      </section>
      <aside className="creation-alternatives" aria-label="其他创建方式">
        <h2>其他创建方式</h2>
        <button type="button" className="btn template-entry" onClick={templates}><Layers3 size={17} />从模板创建<ArrowUpRight size={16} /></button>
        <div className="creation-engines" aria-label="手动创建">{engineIds.map(id => {
          const Icon = icons[id]
          return <button type="button" className="manual-entry" key={id} onClick={() => create(id)}>
            <Icon size={18} /><span>{labels[id]}</span><ArrowUpRight size={15} />
          </button>
        })}</div>
      </aside>
    </div>
  </main>
}
