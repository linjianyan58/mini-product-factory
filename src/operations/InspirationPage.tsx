import { useEffect, useRef, useState } from 'react'
import { Field, Panel, SelectField } from '../components/fields'
import { modelConfigured, type ApiSettings } from '../services/completion'
import { adoptIdea, generateInspiration, type IdeaBrief } from './inspiration'
import type { Idea } from './model'
import { Alert, engineNames, OpsMain, requireSaved, useAction } from './ui'
import type { OpsPage } from './workspace'

const kindChoices: [IdeaBrief['kind'],string][] = [['mixed','单品与系列'],['series','只策划系列'],['single','只策划单品']]

export function InspirationPage({ ops,themes,api,settings,openSeries,openTask }: OpsPage & {
  api:ApiSettings; settings:() => void; openSeries:(id:string) => void; openTask:(id:string) => void
}) {
  const [brief,setBrief] = useState<IdeaBrief>({topic:'',audience:'',channel:'小红书',kind:'mixed'})
  const [runId,setRunId] = useState('')
  const [ideaId,setIdeaId] = useState('')
  const [repairing,setRepairing] = useState(false)
  const request = useRef<AbortController>()
  const action = useAction()
  useEffect(() => () => request.current?.abort(),[])
  const runs = ops.value.inspirationRuns
  const run = runs.find(entry => entry.id === runId) ?? runs.at(-1)
  const idea = run?.ideas.find(entry => entry.id === ideaId) ?? run?.ideas[0]
  const ready = modelConfigured(api)
  const loaded = ops.status !== 'loading' && ops.status !== 'unavailable'

  async function generate() {
    const controller = new AbortController()
    request.current = controller
    const trimmed = { ...brief,topic:brief.topic.trim().slice(0,2000),audience:brief.audience.trim().slice(0,300),channel:brief.channel.trim().slice(0,120) }
    try {
      const next = await generateInspiration({api,brief:trimmed,themes,signal:controller.signal,onRepair:() => setRepairing(true)})
      controller.signal.throwIfAborted()
      requireSaved(await ops.update(state => ({ ...state,inspirationRuns:[...state.inspirationRuns,next] })), ops.lastError)
      setRunId(next.id);setIdeaId('')
      action.setMessage('已生成并保存 3 个方向。')
    } catch (error) {
      if (!controller.signal.aborted) throw error
      action.setMessage('策划已取消。')
    } finally { request.current = undefined;setRepairing(false) }
  }

  async function transfer(chosen:Idea,destination:'series'|'batch') {
    if (!run) return
    let target = ''
    requireSaved(await ops.update(state => {
      const result = adoptIdea(state,run.id,chosen.id,destination,themes)
      target = result.id
      return result.next
    }), ops.lastError)
    if (destination === 'series') openSeries(target)
    else openTask(target)
  }

  const update = (fields:Partial<IdeaBrief>) => setBrief(current => ({ ...current,...fields }))
  return <OpsMain title="灵感策划" subtitle="从一个方向出发，比较爆款假设、产品玩法和系列结构，再决定做哪一款。">
    <Panel title="策划方向" description="填写你已有的想法，或留空让 AI 探索。每次生成三个可比较的方向。">
      <Field label="主题或已有想法" value={brief.topic} onChange={topic => update({ topic })} multi
        placeholder="例如，为通勤场景策划能在几分钟内完成的互动体验" />
      <div className="ops-fields">
        <Field label="目标人群" value={brief.audience} onChange={audience => update({ audience })} placeholder="例如，刚入职的上班族" />
        <Field label="发布渠道" value={brief.channel} onChange={channel => update({ channel })} />
        <SelectField label="策划模式" value={brief.kind} choices={kindChoices} onChange={kind => update({kind:kind as IdeaBrief['kind']})} />
      </div>
      <div className="ops-actions">
        <button className="btn solid" disabled={!ready || !loaded || action.busy} onClick={() => void action.run(generate)}>
          {repairing ? '正在修复方案格式…' : action.busy && request.current ? '正在策划…' : 'AI 生成灵感'}
        </button>
        {action.busy && request.current && <button className="btn" onClick={() => request.current?.abort()}>取消生成</button>}
        {!ready && <button className="btn" onClick={settings}>配置文字模型</button>}
      </div>
      {!ready && <p className="ops-muted">使用「设置」中的策划方案模型。已保存的灵感仍可查看和转入生产。</p>}
      <Alert message={action.message} />
    </Panel>
    {run && <div className="ops-split">
      <Panel title="策划记录">
        <SelectField label="查看历史" value={run.id} choices={[...runs].reverse().map(entry => [entry.id,
          (entry.topic || '自由探索').slice(0,28) + ' · ' + new Date(entry.createdAt).toLocaleString(),
        ])} onChange={id => { setRunId(id);setIdeaId('') }} />
        {run.ideas.map(entry => <button className="ops-list-button" key={entry.id} aria-pressed={idea?.id === entry.id} onClick={() => setIdeaId(entry.id)}>
          <strong>{entry.name}</strong><small>{entry.kind === 'series' ? '系列' : '单品'} · {entry.plans.length} 款 · {entry.category}</small>
        </button>)}
      </Panel>
      {idea && <Panel title={idea.name} description={idea.description}>
        <dl className="ops-idea-details">
          {([['目标人群',idea.audience],['传播标题',idea.hook],['潜力假设',idea.opportunity],['验证方案',idea.validation],['主要风险',idea.risk]]).map(([label,value]) =>
            <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl>
        <div className="ops-actions">
          <button className="btn solid" disabled={action.busy || !loaded} onClick={() => void action.run(() => transfer(idea,'batch'))}>
            {ops.value.tasks.some(item => item.id === idea.taskId) ? '查看批量生产任务' : '发到批量生产'}
          </button>
          <button className="btn" disabled={action.busy || !loaded} onClick={() => void action.run(() => transfer(idea,'series'))}>
            {ops.value.series.some(item => item.id === idea.seriesId) ? '查看已建系列' : '一键创建系列'}
          </button>
        </div>
        <p className="ops-muted">发送到批量生产会创建待开始任务。</p>
        <div className="ops-stack">{idea.plans.map(plan => <details key={plan.name}>
          <summary>{plan.name} · {engineNames[plan.engine]}</summary>
          <p>{plan.positioning}。{plan.gameplay}</p>
          <p className="ops-muted">{plan.distinction} · 主题 {themes.find(theme => theme.id === plan.themeId)?.name ?? plan.themeId}</p>
          {plan.outcomes && <p>{plan.outcomes}</p>}
        </details>)}</div>
      </Panel>}
    </div>}
  </OpsMain>
}
