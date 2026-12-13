import { z } from 'zod'
import { coverPromptFor } from './assistant'
import type { Project } from './project'
import type { Question } from './schema'

type Kind = 'cover' | 'background' | 'mobile-background' | 'question' | 'option' | 'result' | 'scene' | 'ending'
type Slot = { kind: Kind; label: string; image: string; context: string[]; id?: string; optionId?: string }
export type ImageSlot = Slot & { key: string }

export type ImageSlotDecision = {
  key: string
  recommended: boolean
  reason: string
  source: 'heuristic' | 'ai' | 'config'
}
export type ImageSlotPlan = Record<string, ImageSlotDecision>
export type ImagePlanResult = {
  decisions: ImageSlotPlan
  summary: string
  source: 'heuristic' | 'ai'
}

function slot(value: Slot): ImageSlot {
  return { ...value, key: JSON.stringify([value.kind, value.id, value.optionId]) }
}

export function slotOrientation(item: Pick<ImageSlot, 'kind'>): 'landscape' | 'portrait' {
  return item.kind === 'mobile-background' ? 'portrait' : 'landscape'
}

export function missingImageSlots(project: Project): ImageSlot[] {
  const candidates = [
    slot({ kind: 'cover', label: '产品封面', image: project.info.cover, context: [] }),
    slot({ kind: 'background', label: '页面背景 · 横版', image: project.theme.backgroundImage, context: [] }),
    slot({ kind: 'mobile-background', label: '页面背景 · 移动竖版', image: project.theme.mobileBackgroundImage, context: [] }),
  ]
  if (project.engineId === 'quiz') {
    project.config.questions.forEach((question, index) => {
      const label = `第 ${index + 1} 题`
      const context = [question.title, question.description]
      candidates.push(slot({ kind: 'question', label: `${label}配图`, id: question.id, image: question.image, context }))
      question.options.forEach((option, index) => candidates.push(slot({
        kind: 'option', label: `${label} · 选项 ${index + 1}`, id: question.id, optionId: option.id, image: option.image,
        context: [option.text, option.description, ...context],
      })))
    })
    project.config.results.forEach((result, index) => candidates.push(slot({
      kind: 'result', label: `结果封面 · ${result.name.trim() || index + 1}`, id: result.id, image: result.image,
      context: [result.name, result.subtitle, result.era, result.identity, result.occupation, result.story],
    })))
  }
  if (project.engineId === 'story') {
    for (const node of project.config.nodes) {
      if (node.type === 'condition') continue
      candidates.push(slot({
        kind: node.type === 'ending' ? 'ending' : 'scene',
        label: `${node.type === 'ending' ? '结局' : '剧情'}配图 · ${node.name.trim() || node.id}`,
        id: node.id, image: node.image, context: [node.name, node.text],
      }))
    }
  }
  return candidates.filter(item => !item.image.trim())
}

const directions: Record<Exclude<Kind, 'cover'>, string> = {
  background: '设计一个适合桌面横屏浏览的低对比、低细节页面背景，画面主体留空克制，边缘适合裁切，保证叠加卡片和文字后清晰易读。',
  'mobile-background': '设计一个适合手机竖屏浏览的低对比、低细节页面背景，纵向层次自然舒展，中段留出卡片与文字阅读安全区，四周适合裁切，保证叠加文字后清晰易读。',
  question: '用一个清晰场景表现题目设定。在画面中保留悬念，避免突出任何一个答案。',
  option: '重点表现当前选项描述的物件、行动或场景；同组的其它选项需要能被轻松区分。',
  result: '以该结果的身份或意象为主体，呈现一幅适合报告和分享卡的封面。',
  scene: '把该剧情节点写成一个画面，聚焦此刻的环境、行动或关键物件。不要泄露后续剧情。',
  ending: '表现这个结局中的关键瞬间，呈现区别于其他结局的构图和气氛。',
}

export function imagePrompt(project: Project, item: ImageSlot) {
  if (item.kind === 'cover') return project.coverPrompt?.trim() || coverPromptFor(project)
  const { info, theme } = project
  const title = info.name.trim().slice(0, 120) || '未命名产品'
  const mood = (info.subtitle || info.description).trim().slice(0, 260)
  const context = item.context.map(value => value.trim()).filter(Boolean).join('。').slice(0, 680)
  const framing = slotOrientation(item) === 'portrait'
    ? '2:3 竖版，适合手机竖屏阅读与上下安全裁切，不要抢占正文视觉。不要出现文字、标志、水印或界面截图。'
    : '3:2 横版，关键元素居中，边缘可裁切。不要出现文字、标志、水印或界面截图。'
  return [
    `为《${title}》制作一张${item.label.slice(0, 100)}；产品背景：${mood || title}。`,
    directions[item.kind],
    context && `当前画面内容：${context}。`,
    `沿用${theme.name.slice(0, 100)}的整体视觉，配色参考 ${theme.primary}、${theme.secondary} 和 ${theme.background}。`,
    framing,
  ].filter(Boolean).join('\n')
}

export function fillImageSlot(project: Project, item: ImageSlot, image: string): Project {
  if (!missingImageSlots(project).some(candidate => candidate.key === item.key)) return project
  if (item.kind === 'cover') return { ...project, info: { ...project.info, cover: image } }
  if (item.kind === 'background') return { ...project, theme: { ...project.theme, backgroundImage: image } }
  if (item.kind === 'mobile-background') return { ...project, theme: { ...project.theme, mobileBackgroundImage: image } }
  if (project.engineId === 'story') return { ...project, config: {
    ...project.config, nodes: project.config.nodes.map(node => node.id === item.id && !node.image.trim() && node.type !== 'condition' &&
      (node.type === 'ending') === (item.kind === 'ending') ? { ...node, image } : node),
  } }
    if (project.engineId !== 'quiz') return project
  if (item.kind === 'result') return { ...project, config: {
    ...project.config, results: project.config.results.map(result => result.id === item.id && !result.image.trim() ? { ...result, image } : result),
  } }
  return { ...project, config: {
    ...project.config,
    questions: project.config.questions.map(question => {
      if (question.id !== item.id) return question
      if (item.kind === 'question') return question.image.trim() ? question : { ...question, image }
      return { ...question, options: question.options.map(option => option.id === item.optionId && !option.image.trim() ? { ...option, image } : option) }
    }),
  } }
}

const defaultSlotReasons: Record<Exclude<Kind, 'question' | 'option'>, string> = {
  cover: '首屏主视觉，建议保留',
  background: '桌面端页面背景',
  'mobile-background': '移动端竖版页面背景',
  result: '结果报告与分享海报主图',
  scene: '剧情关键画面',
  ending: '结局专属配图',
}

const visualOptionQuestionPattern = /(?:看图|下图|图示|配图|图腾|纹样|图案|配色|色系|色调|画风|穿搭|款式|器物|造型|外观|视觉风格|卡片|塔罗牌|哪张|哪幅|哪款|选一件|挑一件|选一扇|哪扇门|哪把钥匙|visual|palette|pattern|style card)/i
const visualOptionTextPattern = /(?:如图|见图|参考图|配图说明|色块|色卡|配色[：:]|纹样[：:]|图案[：:]|画风[：:]|造型[：:]|外观[：:])/i
const sceneVisualGroups = [
  /(?:渡口|船|码头|海边|岸边|岛屿|河畔|湖边|山路|森林|荒野|sea|forest)/i,
  /(?:暮色|黄昏|黎明|天亮|夜晚|入夜|深夜|星空|月光|日出|日落|夕阳|云海|night)/i,
  /(?:雨|暴雨|雪|雾|晚风|rain)/i,
  /(?:街巷|街道|城镇|城门|夜市|小巷|street)/i,
  /(?:客栈|房间|窗台|花园|庭院|咖啡馆|书店|露台|小屋|走廊|画室|密室|城堡|屋檐|角落|柜台|摊位|room|window|garden|cafe|door)/i,
  /(?:灯|灯火|火光|烛光|影子|篝火|light)/i,
  /(?:旧匣|信封|干叶|旧物|门|桥|楼|塔|箱子|地图|展览|风景|景象|画面|旅行|scene)/i,
]
const explicitSceneCuePattern = /(?:看图|下图|眼前|面前|望见|映入眼帘|摆着|推近|浮现|场景|画面)/i
const abstractQuestionPattern = /(?:怎么梳理|扮演什么角色|第一反应|如何处理|怎么帮|哪种方式|哪条路|成就感|冷启动|被动收入|舒适区|拿不定主意|意见不合|怎么沟通|沟通方式|汇报|预算|薪资|效率|计划|规划|原则|价值观|态度|看法|认为|同意|认同|打分|程度|频率|多久|比例|概率|逻辑|复盘|复利|ROI|KPI|SOP|副业|变现|赛道|推进方式|表达方式)/gi

export function slotSnippet(item: ImageSlot): string {
  const first = item.context.map(value => value.trim()).find(Boolean) ?? ''
  if (!first) return ''
  const compact = first.replace(/\s+/g, ' ')
  return compact.length > 42 ? `${compact.slice(0, 42)}…` : compact
}

function scoreQuestionVisual(question: Question, hasVisualOptions: boolean): number {
  const combined = `${question.title}\n${question.description}`
  const sceneHits = sceneVisualGroups.reduce((count, pattern) => count + Number(pattern.test(combined)), 0)
  let score = Math.min(8, sceneHits * 2)
  if (explicitSceneCuePattern.test(combined)) score += 3
  if (sceneHits >= 1 && question.description.trim().length >= 10) score += 1
  const abstractHits = [...combined.matchAll(abstractQuestionPattern)].length
  if (abstractHits >= 2) score -= 5
  else if (abstractHits === 1) score -= 3
  if (hasVisualOptions) return Math.min(0, score - 6)
  return score
}

function summarizePlan(slots: ImageSlot[], decisions: ImageSlotPlan): string {
  const recommendedCount = slots.filter(item => decisions[item.key]?.recommended).length
  const skippedCount = slots.length - recommendedCount
  return skippedCount > 0
    ? `共 ${slots.length} 处空白位置：推荐生成 ${recommendedCount} 张，智能跳过 ${skippedCount} 处低必要位置。`
    : `共 ${slots.length} 处空白位置：推荐全部生成（${recommendedCount} 张）。`
}

export function recommendImagePlan(project: Project): ImagePlanResult {
  const slots = missingImageSlots(project)
  const decisions: ImageSlotPlan = {}

  for (const item of slots) {
    if (item.kind !== 'question' && item.kind !== 'option') {
      decisions[item.key] = { key: item.key, recommended: true, reason: defaultSlotReasons[item.kind], source: 'heuristic' }
    }
  }

  if (project.engineId === 'quiz') {
    const questions = project.config.questions
    const questionIndexById = new Map(questions.map((question, index) => [question.id, index]))
    const hasVisualOptionsByQuestion = new Set<string>()

    for (const item of slots) {
      if (item.kind !== 'option') continue
      const question = questions.find(entry => entry.id === item.id)
      const option = question?.options.find(entry => entry.id === item.optionId)
      if (!question || !option) continue

      const siblingHasImage = question.options.some(entry => entry.id !== option.id && Boolean(entry.image.trim()))
      const questionText = `${question.title}\n${question.description}`
      const optionText = `${option.text}\n${option.description}`
      let decision: ImageSlotDecision

      if (option.needsImage === true) {
        decision = { key: item.key, recommended: true, reason: '配置已标记该选项需要配图', source: 'config' }
      } else if (siblingHasImage) {
        decision = { key: item.key, recommended: true, reason: '同题已有选项配图，建议补齐保持一致', source: 'heuristic' }
      } else if (option.needsImage === false) {
        decision = { key: item.key, recommended: false, reason: '配置已标记普通文字选项，无需配图', source: 'config' }
      } else if (visualOptionQuestionPattern.test(questionText)) {
        decision = { key: item.key, recommended: true, reason: '题目涉及视觉或样式对比，建议给选项配图', source: 'heuristic' }
      } else if (visualOptionTextPattern.test(optionText)) {
        decision = { key: item.key, recommended: true, reason: '选项含视觉样式说明，建议配图', source: 'heuristic' }
      } else {
        decision = { key: item.key, recommended: false, reason: '文字选项已清晰，默认跳过', source: 'heuristic' }
      }

      if (decision.recommended) hasVisualOptionsByQuestion.add(question.id)
      decisions[item.key] = decision
    }

    for (const question of questions) {
      if (question.options.some(option => Boolean(option.image.trim()))) {
        hasVisualOptionsByQuestion.add(question.id)
      }
    }

    const totalQuestions = questions.length
    const budget = totalQuestions <= 2 ? 1 : Math.min(6, Math.max(1, Math.round(totalQuestions * 0.45)))
    const alreadyFilledCount = questions.filter(question => Boolean(question.image.trim())).length
    const explicitTrueCount = questions.filter(question => !question.image.trim() && question.needsImage === true).length
    let remaining = Math.max(0, budget - alreadyFilledCount - explicitTrueCount)

    const illustratedIndices = new Set<number>()
    questions.forEach((question, index) => {
      if (question.image.trim() || (!question.image.trim() && question.needsImage === true)) {
        illustratedIndices.add(index)
      }
    })

    const candidates: { slot: ImageSlot; index: number; score: number }[] = []
    for (const item of slots) {
      if (item.kind !== 'question') continue
      const question = questions.find(entry => entry.id === item.id)
      if (!question) continue
      const index = questionIndexById.get(question.id) ?? 0
      if (question.needsImage === true) {
        decisions[item.key] = { key: item.key, recommended: true, reason: '配置已标记该题需要配图', source: 'config' }
      } else if (question.needsImage === false) {
        decisions[item.key] = { key: item.key, recommended: false, reason: '配置已标记该题无需配图', source: 'config' }
      } else {
        const hasVisualOptions = hasVisualOptionsByQuestion.has(question.id)
        const score = scoreQuestionVisual(question, hasVisualOptions)
        if (score > 0) {
          candidates.push({ slot: item, index, score })
        } else {
          decisions[item.key] = {
            key: item.key,
            recommended: false,
            reason: hasVisualOptions ? '本题选项已配图，题干可不重复配图' : '偏文字或概念判断，不配图更聚焦',
            source: 'heuristic',
          }
        }
      }
    }

    const picked = new Set<string>()
    while (remaining > 0 && picked.size < candidates.length) {
      let best: { slot: ImageSlot; index: number; rank: number } | undefined
      for (const candidate of candidates) {
        if (picked.has(candidate.slot.key)) continue
        const adjacent = illustratedIndices.has(candidate.index - 1) || illustratedIndices.has(candidate.index + 1)
        const rank = candidate.score + (adjacent ? 0 : 2.5)
        if (!best || rank > best.rank || (rank === best.rank && candidate.index < best.index)) {
          best = { slot: candidate.slot, index: candidate.index, rank }
        }
      }
      if (!best) break
      picked.add(best.slot.key)
      illustratedIndices.add(best.index)
      remaining -= 1
      decisions[best.slot.key] = {
        key: best.slot.key,
        recommended: true,
        reason: '场景画面感较强，建议配图烘托氛围',
        source: 'heuristic',
      }
    }

    for (const candidate of candidates) {
      if (!picked.has(candidate.slot.key)) {
        decisions[candidate.slot.key] = {
          key: candidate.slot.key,
          recommended: false,
          reason: '为控制整体配图密度已跳过，可按需勾选',
          source: 'heuristic',
        }
      }
    }
  }

  return { decisions, summary: summarizePlan(slots, decisions), source: 'heuristic' }
}

export function recommendedImageSlots(project: Project, plan = recommendImagePlan(project)): ImageSlot[] {
  return missingImageSlots(project).filter(item => Boolean(plan.decisions[item.key]?.recommended))
}

function shortSlotId(item: ImageSlot, project: Project, fallbackIndex: number): string {
  if (item.kind === 'cover') return 'cover'
  if (item.kind === 'background') return 'bg-desktop'
  if (item.kind === 'mobile-background') return 'bg-mobile'
  if (project.engineId === 'quiz') {
    if (item.kind === 'question') {
      const qi = project.config.questions.findIndex(question => question.id === item.id)
      return qi >= 0 ? `q${qi + 1}` : `q-${fallbackIndex}`
    }
    if (item.kind === 'option') {
      const qi = project.config.questions.findIndex(question => question.id === item.id)
      const oi = qi >= 0 ? project.config.questions[qi].options.findIndex(option => option.id === item.optionId) : -1
      return qi >= 0 && oi >= 0 ? `q${qi + 1}-o${oi + 1}` : `opt-${fallbackIndex}`
    }
    if (item.kind === 'result') {
      const ri = project.config.results.findIndex(result => result.id === item.id)
      return ri >= 0 ? `r${ri + 1}` : `r-${fallbackIndex}`
    }
  }
  if (project.engineId === 'story') {
    const ni = project.config.nodes.findIndex(node => node.id === item.id)
    const prefix = item.kind === 'ending' ? 'e' : 's'
    return ni >= 0 ? `${prefix}${ni + 1}` : `${prefix}-${fallbackIndex}`
  }
  return `slot-${fallbackIndex}`
}

export function buildImagePlanPrompt(project: Project): { prompt: string; idMap: Record<string, string> } {
  const slots = missingImageSlots(project)
  const idMap: Record<string, string> = {}
  const used = new Set<string>()
  const lines = slots.map((item, index) => {
    let shortId = shortSlotId(item, project, index + 1)
    while (used.has(shortId)) shortId = `${shortId}-${index + 1}`
    used.add(shortId)
    idMap[shortId] = item.key
    const snippet = slotSnippet(item)
    return `- ${shortId} | ${item.kind} | ${item.label}${snippet ? ` | ${snippet}` : ''}`
  })

  const filledHints: string[] = []
  if (project.info.cover.trim()) filledHints.push('封面已有图')
  if (project.theme.backgroundImage.trim()) filledHints.push('桌面横版背景已有图')
  if (project.theme.mobileBackgroundImage.trim()) filledHints.push('移动竖版背景已有图')
  if (project.engineId === 'quiz') {
    const filledQuestions = project.config.questions
      .map((question, index) => question.image.trim() ? `第 ${index + 1} 题` : '')
      .filter(Boolean)
    const partialOptions = project.config.questions
      .map((question, index) => question.options.some(option => option.image.trim()) ? `第 ${index + 1} 题` : '')
      .filter(Boolean)
    if (filledQuestions.length) filledHints.push(`已有题图：${filledQuestions.join('、')}`)
    if (partialOptions.length) filledHints.push(`已有部分选项配图（需注意同题补齐）：${partialOptions.join('、')}`)
  }

  const prompt = [
    '你是一个数字互动产品的视觉配图策划助手，需要在保证体验的同时控制图片总量、避免过度堆砌图片。',
    '请根据产品内容审查以下空白图片位置，判断哪些位置真有必要补图（recommended: true），哪些可以跳过（recommended: false），并给出简短中文理由。',
    '判定原则：',
    '1. 封面（cover）、结果封面（result）、横竖页面背景（background / mobile-background）、剧情关键节点与结局（scene / ending）通常建议保留。',
    '2. 题目配图（question）按需控制密度：优先为有明显场景感、氛围感、具象物件或看图作答的题目配图，节奏上尽量错落分布，全篇题图建议控制在 30%–50%（至多约 6 题）；纯概念、抽象思考或直接行为判断的题目可跳过。',
    '3. 选项配图（option）默认跳过：文字表达已清楚的普通选项不需要配图。仅当题目需要「看图选风格/图案/配色/物件」或「同题已有其他选项配图需要补齐一致」时，才将该题选项设为 recommended: true；同一题若选项配图且题干未要求看图，题干通常不必再重复配图。',
    '4. 返回格式要求：只输出一个严格 JSON 对象，不要附加 Markdown 或解释，格式为：',
    '{ "summary": "一句总结推荐数量与精简思路", "decisions": [{ "id": "短ID", "recommended": true, "reason": "不超过24字原因" }] }',
    '为节省输出长度并避免截断，普通不需要配图的 option 可以省略不写（系统默认将未列出的 option 视为跳过）；但非 option 槽位（如 cover、background、question、result、scene、ending）和确有必要配图的 option 请务必列出。',
    `产品名称：${project.info.name.trim() || '未命名产品'}`,
    `产品简介：${(project.info.subtitle || project.info.description).trim() || '暂无'}`,
    filledHints.length ? `已有配图情况：${filledHints.join('；')}` : '已有配图情况：暂无已有配图',
    '空白图片位置清单（id | 类型 | 标签 | 内容摘要）：',
    lines.join('\n'),
  ].join('\n\n')

  return { prompt, idMap }
}

const aiDecisionSchema = z.object({
  id: z.string().min(1),
  recommended: z.boolean(),
  reason: z.string().max(120).optional(),
})

const aiPlanResponseSchema = z.object({
  summary: z.string().max(240).optional(),
  decisions: z.array(aiDecisionSchema),
})

export function parseImagePlanResponse(raw: unknown, project: Project, idMap: Record<string, string>): ImagePlanResult {
  const parsed = aiPlanResponseSchema.safeParse(raw)
  if (!parsed.success) {
    throw new Error('AI 规划结果格式有误，需要包含 decisions 数组。')
  }

  const slots = missingImageSlots(project)
  const hasNonOptionSlots = slots.some(item => item.kind !== 'option')
  const aiByKey = new Map<string, { recommended: boolean; reason: string }>()
  for (const item of parsed.data.decisions) {
    const key = idMap[item.id]
    if (!key) continue
    aiByKey.set(key, {
      recommended: item.recommended,
      reason: item.reason?.trim() || (item.recommended ? 'AI 判断需要配图' : 'AI 建议跳过以减少冗余'),
    })
  }

  if (hasNonOptionSlots && aiByKey.size === 0) {
    throw new Error('AI 规划未匹配到任何有效图片位置 ID，请按清单中的 id 字段返回。')
  }

  const fallback = recommendImagePlan(project)
  const decisions: ImageSlotPlan = {}

  for (const slotItem of slots) {
    const aiMatch = aiByKey.get(slotItem.key)
    if (aiMatch) {
      decisions[slotItem.key] = {
        key: slotItem.key,
        recommended: aiMatch.recommended,
        reason: aiMatch.reason,
        source: 'ai',
      }
      continue
    }

    if (slotItem.kind === 'option') {
      const heuristic = fallback.decisions[slotItem.key]
      const keepSibling = heuristic?.recommended && heuristic.reason.includes('同题已有选项配图')
      decisions[slotItem.key] = keepSibling
        ? heuristic
        : { key: slotItem.key, recommended: false, reason: '普通文字选项，AI 规划默认跳过', source: 'ai' }
      continue
    }

    decisions[slotItem.key] = fallback.decisions[slotItem.key] ?? {
      key: slotItem.key,
      recommended: true,
      reason: '按默认规则保留',
      source: 'heuristic',
    }
  }

  const summary = parsed.data.summary?.trim() || summarizePlan(slots, decisions)
  return { decisions, summary, source: 'ai' }
}
