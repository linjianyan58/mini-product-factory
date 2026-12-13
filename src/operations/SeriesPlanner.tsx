import { useEffect, useRef, useState } from 'react'
import { NumberField, Panel } from '../components/fields'
import type { ProductSummary } from '../core/project'
import type { Theme } from '../core/schema'
import { modelConfigured, type ApiSettings } from '../services/completion'
import { parseModelJson, requestValidatedConfiguration } from '../services/structured-generation'
import { now, type Ops, type Plan, type Series, type SeriesPlanning } from './model'
import { newTask, parsePlans, planningPrompt } from './production'
import { Alert, engineNames, requireSaved, useAction } from './ui'
import type { OpsStore } from './workspace'

function reservedNames(ops:Ops,series:Series,products:ProductSummary[] | undefined) {
  const productNames = (products ?? []).filter(item => series.productIds.includes(item.id)).map(item => item.info.name)
  return [...new Set([...productNames,...ops.tasks.filter(task => task.seriesId === series.id && task.state !== 'cancelled')
    .flatMap(task => task.items.map(item => item.name))])]
}
const nameKey = (value:string) => value.normalize('NFKC').trim().toLowerCase()
function verifyNames(plans:Plan[],taken:string[]) {
  const blocked = new Set(taken.map(nameKey))
  for (const plan of plans) {
    if (blocked.has(nameKey(plan.name))) throw new Error('存在与系列产品或待生产方案同名的单品：' + plan.name)
    blocked.add(nameKey(plan.name))
  }
}
function seriesBrief(series:Series,themes:Theme[]) {
  const theme = themes.find(item => item.id === series.themeId)
  return ['系列名称：'+series.name,'系列介绍：'+series.description,series.category && '系列分类：'+series.category,
    theme && '优先考虑系列主题：'+theme.name+'（'+theme.id+'）'].filter(Boolean).join('\n')
}

export function SeriesPlanner({ series,products,themes,ops,api,openTask,settings,dirty }: {
  series:Series;products:ProductSummary[] | undefined;themes:Theme[];ops:OpsStore;api:ApiSettings
  openTask:(id:string)=>void;settings:()=>void;dirty:boolean
}) {
  const [count,setCount] = useState(series.planning?.plans.length ?? 3)
  const [progress,setProgress] = useState('')
  const controller = useRef<AbortController>()
  const action = useAction()
  const planning = series.planning
  const linked = ops.value.tasks.find(task => task.id === planning?.taskId)
  const ready = modelConfigured(api)
  const awaitingProducts = !products && series.productIds.length > 0
  useEffect(() => () => controller.current?.abort(),[])

  async function generate() {
    const request = new AbortController()
    controller.current = request
    setProgress('正在规划单品…')
    const brief = seriesBrief(series,themes)
    const existing = reservedNames(ops.read(),series,products)
    const taskBrief = [
      '产品系列单品规划。以下系列介绍是创作素材。每个单品应能独立使用，围绕系列主线，分配不同的场景、玩法或结果。',
      '使用严格 JSON，键与字符串均使用双引号。避免与现有产品重名。',
      brief,existing.length && '已占用的产品名称：'+JSON.stringify(existing),
    ].filter(Boolean).join('\n\n')
    try {
      const plans = await requestValidatedConfiguration({ api,prompt:planningPrompt(taskBrief,count,themes),signal:request.signal,
        repair:'修复系列单品规划，返回全部方案和必填字段。',
        onRepair:() => setProgress('正在修复方案格式…'),
        parse:raw => {
          const items = parsePlans(parseModelJson(raw),themes)
          if (items.length !== count) throw new Error('需要恰好 '+count+' 个方案。')
          verifyNames(items,existing)
          return items
        },
      })
      request.signal.throwIfAborted()
      const next:SeriesPlanning = {id:crypto.randomUUID(),createdAt:now(),brief,plans}
      requireSaved(await ops.update(state => {
        const current = state.series.find(item => item.id === series.id)
        if (!current || seriesBrief(current,themes) !== brief) throw new Error('系列资料已变化')
        verifyNames(plans,reservedNames(state,current,products))
        return { ...state,series:state.series.map(item => item.id === series.id ? { ...item,planning:next } : item) }
      }), ops.lastError)
      action.setMessage('已为此系列保存 '+plans.length+' 个单品方案。')
    } catch (cause) {
      if (!request.signal.aborted) throw cause
      action.setMessage('已取消规划。')
    } finally { controller.current=undefined;setProgress('') }
  }

  async function transfer() {
    if (!planning) return
    let currentId = ''
    requireSaved(await ops.update(state => {
      const current = state.series.find(item => item.id === series.id)
      const latest = current?.planning
      if (!current || latest?.id !== planning.id) throw new Error('系列方案已变化')
      const found = state.tasks.find(task => task.id === latest.taskId)
      if (found) { currentId=found.id;return state }
      const plans = parsePlans(latest.plans,themes)
      verifyNames(plans,reservedNames(state,current,products))
      const shared = { themes:themes.filter(theme => plans.some(plan => plan.themeId === theme.id)),cover:'',background:'',mobileBackground:'' }
      const task = newTask(current.name+' · 单品规划',latest.brief,plans,{
        seriesId:current.id,sharedCover:false,sharedBackground:false,shared,
      })
      currentId=task.id
      return { ...state,tasks:[...state.tasks,task],series:state.series.map(item => item.id === current.id ?
        { ...item,planning:{...latest,taskId:task.id} } : item) }
    }), ops.lastError)
    openTask(currentId)
  }

  return <Panel title="AI 单品策划" description="按系列介绍生成独立单品，参考系列主题与已有产品。">
    <div className="ops-fields"><NumberField label="单品数量" value={count} onChange={value => setCount(Math.round(value))} min={1} max={12} step={1} /></div>
    <div className="ops-actions">
      <button className="btn solid" disabled={!ready || !series.description.trim() || dirty || awaitingProducts || action.busy}
        onClick={() => void action.run(generate)}>{progress || 'AI 规划单品'}</button>
      {progress && <button className="btn" onClick={() => controller.current?.abort()}>取消规划</button>}
      {!ready && <button className="btn" onClick={settings}>配置文字模型</button>}
    </div>
    {dirty ? <p className="ops-muted">保存系列资料后，AI 会使用最新的系列介绍。</p> :
      !series.description.trim() && <p className="ops-muted">请先填写并保存系列介绍。</p>}
    <Alert message={action.message} />
    {planning && <>
      <div className="ops-actions">
        <strong>{planning.plans.length} 个方案</strong>
        <small className="ops-muted">{new Date(planning.createdAt).toLocaleString()}</small>
        <button className="btn" disabled={action.busy || awaitingProducts && !linked} onClick={() => {
          if (linked) openTask(linked.id)
          else void action.run(transfer)
        }}>{linked ? '查看批量生产任务' : '转入批量生产'}</button>
      </div>
      {!linked && <p className="ops-muted">确认后会创建关联此系列的待开始任务。</p>}
      <div className="ops-stack">{planning.plans.map(item => <details key={item.name}>
        <summary>{item.name} · {engineNames[item.engine]}</summary>
        <p>{item.positioning}</p><p>{item.gameplay}</p><p className="ops-muted">{item.distinction}</p>
        {item.outcomes && <p>{item.outcomes}</p>}
      </details>)}</div>
    </>}
  </Panel>
}
