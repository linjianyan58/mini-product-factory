import { z } from 'zod'
import { buildCreationPrompt } from '../core/assistant'
import { parseModelJson } from '../core/json'
import type { Project } from '../core/project'
import type { Theme } from '../core/schema'
import { initialOps, now, parseOps, planSchema, recordId, recoverTasks, type Plan, type Series, type Task, type TaskItem } from './model'

export const parseStoredOps = (raw: unknown) => raw === undefined ? initialOps() : recoverTasks(parseOps(raw))

export function barePlan(themeId: string): Plan {
  return { name:'', positioning:'', audience:'', gameplay:'', engine:'quiz', distinction:'', themeId,
    amount:8, structure:'', outcomes:'', sharing:'' }
}
const planList = z.array(planSchema).min(1).max(30)
const planResponse = z.object({ plans: planList })
export function extractJson(text: string): unknown {
  return parseModelJson(text, 500_000)
}
export function parsePlans(raw: unknown, themes: Theme[]) {
  const plans = Array.isArray(raw) ? planList.parse(raw) : planResponse.parse(raw).plans
  const names = plans.map(plan => plan.name.toLowerCase())
  if (new Set(names).size !== names.length) throw new Error('方案名称重复，请让每个产品使用独立名称。')
  if (plans.some(plan => !themes.some(theme => theme.id === plan.themeId))) throw new Error('方案引用了未知主题，请为方案选择已有主题。')
  return plans
}
export function planningPrompt(brief: string, amount: number, themes: Theme[]) {
  return [
    '你是数字产品策划。请仅返回符合 JSON Schema 的 JSON 对象，plans 中包含所有方案。不要生成产品代码。',
    `恰好提出 ${amount} 个内容独立的方案。用不同定位、玩法或结果机制区分同系列的产品，主题可以共享。`,
    'engine 取 quiz（互动测验）、story（剧情分支）或 utility（计算工具）。amount 表示题目、节点或输入的建议数量。',
    'structure 写评分维度、剧情结构或计算规则，outcomes 写结果类型，sharing 写分享形式。',
    '可用主题（ID → 名称）：' + themes.map(theme => `${theme.id} → ${theme.name}`).join('；'),
    '用户需求：' + brief,
    JSON.stringify(z.toJSONSchema(planResponse)),
  ].join('\n\n')
}
export function itemBrief(task: Task, plan: Plan) {
  return [
    task.brief, `产品名称：${plan.name}`, `定位：${plan.positioning}`, `目标用户：${plan.audience}`,
    `核心玩法：${plan.gameplay}`, `与同系列区别：${plan.distinction}`, `应使用主题 ID：${plan.themeId}`,
    `建议内容量：${plan.amount}`, `结构：${plan.structure}`, `结果：${plan.outcomes}`, `分享：${plan.sharing}`,
  ].join('\n')
}
export function themesForItem(task: Task,item: TaskItem,themes: Theme[]) {
  const selected = task.shared?.themes.find(theme => theme.id === item.themeId) ?? themes.find(theme => theme.id === item.themeId)
  if (!selected) throw new Error('方案指定的主题已不可用，请重新创建任务并选择主题。')
  return [selected]
}
export const taskItemPrompt = (task: Task, item: TaskItem, themes: Theme[]) =>
  buildCreationPrompt(itemBrief(task, item), themesForItem(task,item,themes), item.engine)

export function newTask(name: string, brief: string, plans: Plan[], options: Pick<Task,'seriesId'|'sharedCover'|'sharedBackground'|'shared'>): Task {
  return { ...recordId(), name: name.trim() || '批量生产任务', brief, ...options, createdAt: now(), state:'waiting',
    items: plans.map(plan => ({ ...plan, id:crypto.randomUUID(), state:'pending', error:'' })) }
}
export function stageDraft(draft: Project, item: TaskItem, task: Task, themes: Theme[], series?: Series): Project {
  const [theme] = themesForItem(task,item,themes)
  const seriesTheme = series && themes.find(theme => theme.id === series.themeId)
  const { components } = task.shared ?? {}
  const cover = task.shared?.cover ?? (task.sharedCover ? series?.cover : '')
  const background = task.shared?.background ?? (task.sharedBackground ? seriesTheme?.backgroundImage : '')
  const mobileBackground = (task.shared?.mobileBackground || (task.sharedBackground ? seriesTheme?.mobileBackgroundImage : '')) ?? ''
  return { ...draft, id: item.id, status:'draft', theme: { ...structuredClone(theme),
    ...(components && { button:components.button,card:components.card,resultCard:components.resultCard }),
    backgroundImage: background || theme.backgroundImage,
    mobileBackgroundImage: mobileBackground || theme.mobileBackgroundImage },
    info: { ...draft.info,...(components && { brand:components.brand,disclaimer:components.disclaimer }),name:item.name,cover:cover || draft.info.cover } }
}
export function taskState(items: TaskItem[]): Task['state'] {
  if (items.some(item => item.state === 'generating')) return 'generating'
  if (items.some(item => item.state === 'pending')) return 'waiting'
  if (items.some(item => item.state === 'failed')) return 'partial'
  if (items.some(item => item.state === 'review')) return 'review'
  return 'complete'
}
export function newSeries(name = ''): Series {
  const date = now()
  return { ...recordId(), name, description:'', cover:'', category:'', themeId:'', productIds:[],
    createdAt:date, updatedAt:date, status:'draft', history:[{at:date, note:'创建系列'}] }
}
export function amendSeries(series: Series, fields: Partial<Series>, note: string): Series {
  const date = now()
  return { ...series, ...fields, updatedAt:date, history:[...series.history,{at:date,note}] }
}
