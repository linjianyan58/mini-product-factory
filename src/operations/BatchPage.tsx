import { useEffect, useState } from 'react'
import { Field, NumberField, Panel, SelectField } from '../components/fields'
import { GenerationProgress } from '../components/generation-progress'
import { Preview } from '../components/preview'
import type { Project } from '../core/project'
import { modelConfigured, type ApiSettings } from '../services/completion'
import { requestValidatedConfiguration } from '../services/structured-generation'
import type { Plan, Task, TaskItem } from './model'
import { barePlan, extractJson, newTask, parsePlans, planningPrompt, taskItemPrompt } from './production'
import { Alert, copyText, engineNames, OpsMain, requireSaved, themeChoices, Toggle, useAction } from './ui'
import type { useProduction } from './use-production'
import type { OpsPage } from './workspace'

export const taskLabels: Record<Task['state'], string> = {
  waiting:'等待中', generating:'生成中', paused:'已暂停', review:'待审核', complete:'已完成', partial:'部分失败', cancelled:'已取消',
}
const itemLabels = { pending:'等待', generating:'生成中', review:'待审核', done:'草稿已入库', failed:'失败' }
const textFields: [keyof Omit<Plan,'engine'|'amount'|'themeId'>, string][] = [
  ['name','产品名称'], ['positioning','定位'], ['audience','目标用户'], ['gameplay','核心玩法'], ['distinction','差异点'],
  ['structure','评分维度、剧情结构或计算规则'], ['outcomes','结果类型'], ['sharing','分享形式'],
]
export function BatchPage({ ops, products, themes, open, planningApi, production, initialSeries, initialTask, adopt, batchExport, batchQA }: OpsPage & {
  planningApi: ApiSettings; production: ReturnType<typeof useProduction>; initialSeries: string
  initialTask?:string
  adopt: (task: Task, item: TaskItem) => Promise<void>; batchQA: (ids: string[]) => void
  batchExport: (products: Project[], name: string) => Promise<void>
}) {
  const [brief, setBrief] = useState('')
  const [name, setName] = useState('')
  const [count, setCount] = useState(3)
  const [seriesId, setSeries] = useState(initialSeries)
  const [sharedCover, setSharedCover] = useState(false)
  const [sharedBackground, setSharedBackground] = useState(false)
  const [componentSource,setComponentSource] = useState('')
  const [plans, setPlans] = useState<Plan[]>([])
  const [raw, setRaw] = useState('')
  const [itemRaw, setItemRaw] = useState('')
  const [taskId, setTaskId] = useState(initialTask ?? '')
  const [itemId, setItemId] = useState('')
  const [mode, setMode] = useState<'phone'|'desktop'>('phone')
  const [showPlan, setShowPlan] = useState(!ops.value.tasks.length || Boolean(initialSeries))
  const action = useAction()
  const [request, setRequest] = useState<AbortController>()
  const [planStage, setPlanStage] = useState('')
  useEffect(() => () => request?.abort(), [request])
  const task = ops.value.tasks.find(item => item.id === taskId) ?? ops.value.tasks.at(-1)
  const item = task?.items.find(entry => entry.id === itemId) ?? task?.items[0]
  const prompt = brief.trim() ? planningPrompt(brief, count, themes) : ''
  const members = task ? products.filter(product => task.items.some(entry => entry.id === product.id && entry.state === 'done')) : []
  async function AIPlan() {
    const controller = new AbortController()
    setRequest(controller)
    setPlanStage(`正在 AI 规划 ${count} 套产品方案…`)
    try {
      const next = await requestValidatedConfiguration({
        api: planningApi,
        prompt,
        signal: controller.signal,
        repair: `上次生成的规划方案 JSON 格式或方案数量（需恰好 ${count} 份）有误，请严格修复并仅返回合法 JSON。`,
        onRepair: () => setPlanStage('检测到方案格式或数量偏差，正在自动修复并重试（1/1）…'),
        parse: text => {
          const items = parsePlans(extractJson(text), themes)
          if (items.length !== count) throw new Error(`模型返回了 ${items.length} 份方案，预期 ${count} 份。可重试或手动调整。`)
          return items
        },
      })
      setPlans(next)
    } catch (cause) {
      if (controller.signal.aborted) {
        action.setMessage('已取消方案策划。')
        return
      }
      throw cause
    } finally {
      setRequest(undefined)
      setPlanStage('')
    }
  }
  return <OpsMain title="批量生产" subtitle="先规划差异化产品，再把逐项审核通过的配置保存为产品草稿。">
    <Alert message={action.message || production.error} />
    <div className="ops-actions"><button className="btn solid" aria-expanded={showPlan} onClick={() => setShowPlan(!showPlan)}>{showPlan ? '收起规划' : '新建生产规划'}</button></div>
    {showPlan && <Panel title="产品规划">
      <Field label="产品方向" multi value={brief} onChange={setBrief} placeholder="例如：为通勤者设计三款轻量互动产品，分别使用不同引擎。" />
      <div className="ops-fields"><Field label="任务名称" value={name} onChange={setName} />
        <NumberField label="目标产品数量" value={count} min={1} max={30} step={1} onChange={value => setCount(Math.round(value))} />
        <SelectField label="关联系列" value={seriesId} choices={[[ '', '独立生产' ], ...ops.value.series.map((s):[string,string] => [s.id,s.name])]} onChange={setSeries} /></div>
      <SelectField label="复用组件规范" value={componentSource} onChange={setComponentSource}
        choices={[[ '', '分别生成署名、免责声明与组件样式' ],...products.map((product):[string,string] => [product.id,product.info.name])]} />
      {seriesId && <div className="ops-actions"><Toggle label="复用系列封面" checked={sharedCover} onChange={setSharedCover} /><Toggle label="复用系列主题背景图" checked={sharedBackground} onChange={setSharedBackground} /></div>}
      <div className="ops-actions"><button className="btn solid" disabled={!prompt || action.busy || !modelConfigured(planningApi)} onClick={() => void action.run(AIPlan)}>AI 生成方案</button>
        <button className="btn" disabled={plans.length >= 30} onClick={() => setPlans([...plans,barePlan(themes[0]?.id ?? '')])}>添加手动方案</button></div>
      <GenerationProgress
        active={Boolean(planStage)}
        stage={planStage}
        estimate="多款产品方案规划约需 15–40 秒"
        onCancel={() => request?.abort()}
        cancelLabel="停止策划请求"
      />
      <details><summary>使用外部 AI</summary><div className="ops-stack">
        <Field label="方案提示词" multi value={prompt} onChange={() => {}} />
        <button className="btn" disabled={!prompt || action.busy} onClick={() => void action.run(() => copyText(prompt))}>复制方案提示词</button>
        <Field label="粘贴规划 JSON" multi value={raw} onChange={setRaw} />
        <button className="btn" onClick={() => void action.run(() => setPlans(parsePlans(extractJson(raw), themes)))}>校验并载入方案</button>
      </div></details>
      {!!plans.length && <div className="ops-plan-grid">{plans.map((entry,index) =>
        <details key={index} open={plans.length === 1 || undefined}><summary>{index+1}. {entry.name || '未命名方案'} · {engineNames[entry.engine]}</summary>
          <div className="ops-fields">{textFields.map(([key,label]) =>
            <Field key={key} label={label} value={entry[key]} onChange={value => setPlans(plans.map((p,i) => i === index ? { ...p, [key]:value } : p))} />)}
            <SelectField label="推荐引擎" value={entry.engine} choices={Object.entries(engineNames)} onChange={engine =>
              setPlans(plans.map((p,i) => i === index ? { ...p, engine:engine as Plan['engine'] } : p))} />
            <SelectField label="视觉主题" value={entry.themeId} choices={themeChoices(themes)} onChange={themeId =>
              setPlans(plans.map((p,i) => i === index ? { ...p, themeId } : p))} />
            <NumberField label="建议题目、节点或输入数" min={1} max={100} step={1} value={entry.amount} onChange={amount =>
              setPlans(plans.map((p,i) => i === index ? { ...p, amount:Math.round(amount) } : p))} /></div>
          <div className="ops-actions"><button className="btn compact" disabled={!index} onClick={() => {
            const list = [...plans]; [list[index-1],list[index]] = [list[index],list[index-1]]; setPlans(list)
          }}>上移方案</button><button className="btn compact" onClick={() => setPlans(plans.filter((_,i) => i !== index))}>删除方案</button></div>
        </details>)}</div>}
      <button className="btn solid" disabled={!plans.length || action.busy} onClick={() => void action.run(async () => {
        const validated = parsePlans(plans,themes)
        const series = ops.read().series.find(entry => entry.id === seriesId)
        const reference = products.find(entry => entry.id === componentSource)
        const seriesTheme = themes.find(theme => theme.id === series?.themeId)
        const shared = { themes:themes.filter(theme => validated.some(plan => plan.themeId === theme.id)),
          cover:sharedCover ? series?.cover ?? '' : '',
          background:sharedBackground ? seriesTheme?.backgroundImage ?? '' : '',
          mobileBackground:sharedBackground ? seriesTheme?.mobileBackgroundImage ?? '' : '',
          components:reference && { brand:reference.info.brand,disclaimer:reference.info.disclaimer,
            button:reference.theme.button,card:reference.theme.card,resultCard:reference.theme.resultCard } }
        const next = newTask(name,brief,validated,{ seriesId,sharedCover,sharedBackground,shared })
        requireSaved(await ops.update(state => ({ ...state, tasks:[...state.tasks,next] })), ops.lastError)
        setTaskId(next.id); setItemId(''); setShowPlan(false); setPlans([]); setRaw('')
      })}>确认规划并保存任务</button>
    </Panel>}
    <div className="ops-split"><Panel title="生产任务">
      {!ops.value.tasks.length && <p className="ops-muted">还没有生产任务。</p>}
      {[...ops.value.tasks].reverse().map(entry => <button key={entry.id} className="ops-list-button" aria-pressed={task?.id === entry.id}
        onClick={() => { setTaskId(entry.id); setItemId(''); setItemRaw('') }}><strong>{entry.name}</strong><small>{taskLabels[entry.state]} · {entry.items.filter(i => i.state === 'done').length}/{entry.items.length} 已入库 · {entry.items.filter(i => i.state === 'failed').length} 失败</small></button>)}
    </Panel>
    {task && <Panel title={task.name} description={`${taskLabels[task.state]} · 创建于 ${new Date(task.createdAt).toLocaleString()}`}>
      {task.seriesId && <p className="ops-muted">关联系列 · {ops.value.series.find(series => series.id === task.seriesId)?.name ?? '系列已移除'}</p>}
      <details><summary>查看生产方案</summary><div className="ops-stack">
        {task.brief && <p className="ops-task-brief">{task.brief}</p>}
        <ul>{task.items.map(entry => <li key={entry.id}><strong>{entry.name}</strong> · {engineNames[entry.engine]} · {entry.gameplay}</li>)}</ul>
      </div></details>
      {production.activeId === task.id ? (
        <GenerationProgress
          active
          stage={
            production.progress?.taskId === task.id
              ? production.progress.phase === 'repairing'
                ? `正在自动修正《${production.progress.itemName}》校验问题…`
                : `正在生成第 ${production.progress.index}/${production.progress.total} 款：《${production.progress.itemName}》`
              : '正在批量生成产品配置…'
          }
          estimate="单款完整配置约需 25–60 秒"
          current={task.items.filter(i => ['done','review','failed'].includes(i.state)).length}
          total={task.items.length}
        />
      ) : (
        <progress max={task.items.length} value={task.items.filter(i => ['done','review','failed'].includes(i.state)).length} aria-label="配置生成进度" />
      )}
      <div className="ops-actions">
        {['waiting','paused','partial'].includes(task.state) && task.items.some(i => i.state === 'pending') && <button className="btn solid" disabled={!!production.activeId} onClick={() => void production.start(task.id)}>{task.state === 'paused' ? '继续生成' : '开始生成'}</button>}
        {production.activeId === task.id && <button className="btn" onClick={() => void production.stop(task.id,false)}>暂停生成</button>}
        {!production.activeId && task.state === 'generating' && <button className="btn" onClick={() => void production.stop(task.id,false)}>恢复中断任务</button>}
        {task.state !== 'cancelled' && task.items.some(i => i.state === 'failed') && <button className="btn" disabled={!!production.activeId} onClick={() => void production.start(task.id,true)}>重试失败项</button>}
        {!['cancelled','complete'].includes(task.state) && <button className="btn" onClick={() => {
          if (window.confirm('取消这个任务？已入库的草稿会保留。')) void production.stop(task.id,true)
        }}>取消任务</button>}
        {members.length > 0 && <><button className="btn" onClick={() => batchQA(members.map(p => p.id))}>批量检查</button>
          <button className="btn" disabled={action.busy} onClick={() => void action.run(() => batchExport(members,task.name))}>批量导出 ZIP</button></>}
      </div>
      <SelectField label="审核产品" value={item?.id ?? ''} choices={task.items.map(i => [i.id,`${i.name} · ${itemLabels[i.state]}`])} onChange={id => { setItemId(id); setItemRaw('') }} />
      {item?.error && <Alert message={item.error} />}
      {item && item.state !== 'done' && task.state !== 'cancelled' && <details><summary>外部 AI / 手动导入配置</summary><div className="ops-stack">
        <button className="btn" onClick={() => void action.run(() => copyText(taskItemPrompt(task,item,themes)))}>复制这款产品的提示词</button>
        <button className="btn" onClick={() => void action.run(() => copyText(task.items.map(i => taskItemPrompt(task,i,themes)).join('\n\n----------\n\n')))}>复制全部产品的提示词</button>
        <Field label="粘贴产品配置 JSON" multi value={itemRaw} onChange={setItemRaw} />
        <button className="btn" disabled={!itemRaw.trim() || !!production.activeId || action.busy} onClick={() => void action.run(async () => {
          await production.importItem(task.id,item.id,itemRaw); setItemRaw('')
        })}>校验并预览草稿</button>
      </div></details>}
      {item?.state === 'done' && <button className="btn" onClick={() => open(item.id)}>打开已入库的草稿</button>}
      {item?.draft && item.state === 'review' && <><Preview key={item.id} product={item.draft} mode={mode} setMode={setMode} pages />
        <button className="btn solid" disabled={action.busy || task.state === 'cancelled'} onClick={() => void action.run(() => adopt(task,item))}>确认并保存为新草稿</button></>}
    </Panel>}</div>
  </OpsMain>
}
