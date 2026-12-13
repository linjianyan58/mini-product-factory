import { z } from 'zod'
import type { Theme } from '../core/schema'
import type { ApiSettings } from '../services/completion'
import { parseModelJson, requestValidatedConfiguration } from '../services/structured-generation'
import { inspirationSchema, now, recordId, type Idea, type InspirationRun, type Ops } from './model'
import { amendSeries, newSeries, newTask, parsePlans } from './production'

export type IdeaBrief = { topic:string; audience:string; channel:string; kind:'mixed'|Idea['kind'] }
const response = z.object({ ideas:z.array(inspirationSchema).length(3) })
const normalized = (value:string) => value.normalize('NFKC').trim().toLowerCase()

export function inspirationPrompt(brief:IdeaBrief,themes:Theme[]) {
  const scope = { mixed:'至少一个单品方向和一个系列方向',single:'全部为单品方向',series:'全部为系列方向' }[brief.kind]
  return [
    '你是数字互动产品策划。只返回一个符合 JSON Schema 的 JSON 对象，给出恰好 3 个切入点不同的候选方案。键和字符串一律使用双引号，禁止注释、末尾逗号、Markdown 及解释。',
    '灵感模式：' + scope + '。single 恰好 1 款，series 包含 2–6 款有关联但玩法或结果各不相同的产品。',
    '用 audience 定义具体人群和使用场景，hook 给出可发布的一句话标题，opportunity 解释为何可能吸引点击或分享，validation 提供低成本验证动作、观察指标和通过标准，risk 指出一个失败风险。潜力是待验证假设，不引用虚构热榜、销量、流量或保证爆款。',
    '仅策划可用问卷、互动剧情或计算工具实现的产品。engine 只能取 quiz、story、utility。amount 是题目数、剧情节点数或输入数。每个 plans 项填写定位、人群、玩法、区别、结构、结果与分享方式。themeId 必须使用给出的 ID。不给代码、图片地址或销售承诺。',
    '当前主题库：' + themes.map(theme => theme.id + ' = ' + theme.name).join('；'),
    '用户策划要求：' + JSON.stringify(brief),
    JSON.stringify(z.toJSONSchema(response)),
  ].join('\n\n')
}
export function parseInspiration(raw:string,brief:IdeaBrief,themes:Theme[]): InspirationRun {
  const result = response.safeParse(parseModelJson(raw))
  if (!result.success) throw new Error('模型返回的灵感格式不完整，请重新生成。字段 ' + result.error.issues[0].path.join('.'))
  const names = result.data.ideas.map(idea => normalized(idea.name))
  if (new Set(names).size !== names.length) throw new Error('AI 返回了同名方案，请重新生成。')
  if (brief.kind === 'mixed' ? new Set(result.data.ideas.map(idea => idea.kind)).size !== 2 :
    result.data.ideas.some(idea => idea.kind !== brief.kind)) throw new Error('模型返回的方案类型与策划模式不符。')
  const ideas = result.data.ideas.map(idea => ({
    ...idea, id:crypto.randomUUID(), plans:validatedPlans(idea,themes),
  }))
  return { ...recordId(),createdAt:now(),topic:brief.topic,audience:brief.audience,channel:brief.channel,ideas }
}

export function generateInspiration({ api,brief,themes,signal,onRepair }: {
  api:ApiSettings; brief:IdeaBrief; themes:Theme[]; signal:AbortSignal; onRepair?:() => void;
}) {
  return requestValidatedConfiguration({api,signal,onRepair,prompt:inspirationPrompt(brief,themes),
    parse:raw => parseInspiration(raw,brief,themes),
    repair:'修复上一份灵感方案，并重新输出包含全部三个方案的严格 JSON 对象。请根据错误修改语法、字段或数量。'})
}
function validatedPlans(idea:Pick<Idea,'kind'|'plans'|'themeId'>,themes:Theme[]) {
  if (!themes.some(theme => theme.id === idea.themeId)) throw new Error('系列主题已不存在，请用现有主题重新策划。')
  if (idea.kind === 'single' ? idea.plans.length !== 1 : idea.plans.length < 2) throw new Error('单品需包含 1 款产品，系列需包含 2–6 款。')
  const plans = parsePlans(idea.plans,themes)
  if (new Set(plans.map(plan => normalized(plan.name))).size !== plans.length) throw new Error('方案含有重复产品名称。')
  return plans
}
export function adoptIdea(ops:Ops,runId:string,ideaId:string,destination:'series'|'batch',themes:Theme[]) {
  const run = ops.inspirationRuns.find(entry => entry.id === runId)
  const idea = run?.ideas.find(entry => entry.id === ideaId)
  if (!run || !idea) throw new Error('该灵感已不可用。')
  const series = ops.series.find(item => item.id === idea.seriesId)
  const task = ops.tasks.find(item => item.id === idea.taskId)
  const existing = destination === 'series' ? series : task
  if (existing) return { next:ops,id:existing.id }

  const plans = validatedPlans(idea,themes)
  let next = ops
  let link: { seriesId:string } | { taskId:string }
  if (destination === 'series') {
    const productIds = task && !task.seriesId ? task.items.filter(item => item.state === 'done').map(item => item.id) : []
    const created = amendSeries(newSeries(idea.name),{
      description:[idea.description,'目标人群：'+idea.audience,'传播切口：'+idea.hook,'验证计划：'+idea.validation].join('\n\n'),
      category:idea.category,themeId:idea.themeId,productIds,
    },'由灵感策划创建')
    next = { ...ops,series:[...ops.series,created],tasks:task && !task.seriesId
      ? ops.tasks.map(entry => entry.id === task.id ? { ...entry,seriesId:created.id } : entry) : ops.tasks }
    link = { seriesId:created.id }
  } else {
    const brief = [run.topic,idea.description,'目标人群：'+idea.audience,'发布渠道：'+run.channel,'传播切口：'+idea.hook,'验证计划：'+idea.validation]
      .filter(Boolean).join('\n')
    const shared = { themes:themes.filter(theme => plans.some(plan => plan.themeId === theme.id)),cover:'',background:'',mobileBackground:'' }
    const created = newTask(idea.name,brief,plans,{ seriesId:series?.id ?? '',sharedCover:false,sharedBackground:false,shared })
    next = { ...ops,tasks:[...ops.tasks,created] }
    link = { taskId:created.id }
  }
  const id = 'seriesId' in link ? link.seriesId : link.taskId
  return { id,next:{ ...next,inspirationRuns:next.inspirationRuns.map(entry => entry.id === runId ? {
    ...entry,ideas:entry.ideas.map(item => item.id === ideaId ? { ...item,...link } : item),
  } : entry) } }
}
