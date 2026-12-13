import { z } from 'zod'
import defaultLabels from '../data/templates/report-labels.json'
import { engineFor, engineIds, isEngineId, type EngineId } from './engines/registry'
import { parseModelJson } from './json'
import { createAnyProject, parseProject, type Project } from './project'
import { infoSchema, type ReportLabels, type Theme } from './schema'

export type AssistantSpec = {
  productName?: string
  questionCount?: number
  minOptions?: number
  resultCount?: number
  storyMinChars?: number
  storyMaxChars?: number
  customResultFields?: string[]
}

const reportLabelSlots = ['era', 'identity', 'occupation', 'traits', 'wish', 'mapping'] as const
const allReportLabelKeys = ['era', 'identity', 'occupation', 'traits', 'story', 'wish', 'mapping'] as const

const draftSchema = z.strictObject({
  engineId: z.string(), themeId: z.string(), info: infoSchema, config: z.unknown(),
  coverPrompt: z.string().trim().min(1).max(6000).optional(),
})
const guidelines: Record<EngineId, string> = {
  quiz: '至少 3 个评分维度、6–10 道具体生活情境单选题；除非用户另有指定，每道题必须提供 4 个差异化选项（A/B/C/D，不要只写 2 项）。分数和画像引用已定义维度，每个结果有全部画像和非负权重，至少 4 个差异化可匹配结果。每个结果的 story 描述正文须充实具体（不少于 90 字），并填写 reportLabels 对应的各结果字段，题目和选项不要重复。控制配图密度：仅在强场景感或强画面感的关键题目（约 30%–50%、至多 6 题）设 needsImage: true，纯概念或文字题设 false；选项默认 needsImage: false，仅在必须借助图片区分视觉风格、样式、物件或配色时设为 true。',
  story: '必须恰好一个 start 节点。每个非结局出口都要指向存在的节点。choice 至少两个行动，condition 按顺序判断并有默认出口。规则中 variable 和变化值键须引用现有状态变量。安排可以实际达到的不同结局，并在 x/y 上布置画布。',
  utility: '变量 ID 使用 ASCII 字母、数字、下划线，首字母不能是数字。公式可使用 + - * / % ^、比较、&& || ! 与 if、abs、round、floor、ceil、sqrt、pow、min、max、sum、avg、count、len、days。默认值为字符串。单选默认值为选项 ID，多选以逗号分隔。公式引用需要存在且无循环；分类下限闭、上限开，null 表示无限。',
  party: '配置玩家人数范围（minPlayers <= maxPlayers）、回合数与单轮计时秒数。若 winMode 为 elimination，至少需 1 个 spy 和 1 个 civilian 角色。提供不少于回合数的随机题库 prompts，并写好各阵营胜负结算文案。若需求为多合一聚会合集（含真心话大冒险、谁是卧底、默契挑战、随机抽签等），请设置 toolbox.enabled = true，且为避免超出单次输出长度，每类题库（truths、dares、undercoverPairs、tacitQuestions、lotteryItems）仅生成 8–12 条精选原创内容，系统会自动补足大题库。',
  custom: '输出单文件离线 HTML（CSS/JS/SVG 全部内联，不含外部 CDN 或字体，不使用 alert/prompt），包含 data-gyy-page="start"（测试类必需 result）和 window.GYY = { goto, demo }，并可调用工厂注入的 window.MPF。',
}

export function parseCustomResultFields(input: string): string[] {
  const unique: string[] = []
  for (const part of input.split(/[、\/,，和与及\n]+/)) {
    const clean = part.trim()
    if (clean && !unique.includes(clean)) unique.push(clean)
    if (unique.length >= reportLabelSlots.length) break
  }
  return unique
}

export function extractImplicitSpec(brief: string): AssistantSpec {
  const text = brief.trim()
  if (!text) return {}
  const spec: AssistantSpec = {}
  const nameMatch = text.match(/(?:创建|制作|设计|生成|做一个|做一款|产品名[称为是：:]+|名称[为是：:]+)\s*《([^》]{2,40})》/)
  if (nameMatch) spec.productName = nameMatch[1].trim()

  const questionMatch = text.match(/(\d{1,2})\s*道\s*(?:测试|情境|选择|问答|单选)?题(?!库)/)
  if (questionMatch) {
    const count = Number(questionMatch[1])
    if (count >= 1 && count <= 50) spec.questionCount = count
  }

  const optionCountMatch = text.match(/每(?:道|个)?题[^\n。；;]{0,12}?(\d)\s*个?选项/)
  if (optionCountMatch) {
    const count = Number(optionCountMatch[1])
    if (count >= 2 && count <= 8) spec.minOptions = count
  } else {
    const letterOptionsMatch = text.match(/每(?:道)?题[^\n。；;]{0,12}?([A-F](?:\s*[/、,，]\s*[A-F])+)/i)
    if (letterOptionsMatch) {
      const letters = letterOptionsMatch[1].match(/[A-F]/gi)
      if (letters && letters.length >= 2 && letters.length <= 6) spec.minOptions = letters.length
    }
  }

  const resultMatch = text.match(/(\d{1,2})\s*(?:个|种)\s*(?:不同)?结果/)
  if (resultMatch) {
    const count = Number(resultMatch[1])
    if (count >= 2 && count <= 20) spec.resultCount = count
  }

  const rangeMatch = text.match(/(\d{2,4})\s*[-–—~～至到]\s*(\d{2,4})\s*字/)
  if (rangeMatch) {
    const min = Number(rangeMatch[1])
    const max = Number(rangeMatch[2])
    if (min >= 20 && max >= min && max <= 2000) {
      spec.storyMinChars = min
      spec.storyMaxChars = max
    }
  } else {
    const minOnlyMatch = text.match(/(?:不少于|至少|最少)\s*(\d{2,4})\s*字/)
    if (minOnlyMatch) {
      const min = Number(minOnlyMatch[1])
      if (min >= 20 && min <= 2000) spec.storyMinChars = min
    }
  }

  const fieldsMatch = text.match(/(?:结果字段|结果包含|结果需含|报告字段|报告包含)[：:\s（(]*([^\n。；;）)]{2,80})/)
  if (fieldsMatch) {
    const fields = parseCustomResultFields(fieldsMatch[1])
    if (fields.length > 0) spec.customResultFields = fields
  }
  return spec
}

export function mergeAssistantSpecs(base?: AssistantSpec, override?: AssistantSpec): AssistantSpec {
  const customResultFields = override?.customResultFields?.length ? override.customResultFields : base?.customResultFields
  return {
    productName: override?.productName?.trim() || base?.productName?.trim() || undefined,
    questionCount: override?.questionCount ?? base?.questionCount,
    minOptions: override?.minOptions ?? base?.minOptions,
    resultCount: override?.resultCount ?? base?.resultCount,
    storyMinChars: override?.storyMinChars ?? base?.storyMinChars,
    storyMaxChars: override?.storyMaxChars ?? base?.storyMaxChars,
    ...(customResultFields?.length ? { customResultFields } : {}),
  }
}

export function formatSpecPrompt(spec?: AssistantSpec, engineId?: EngineId): string {
  if (!spec) return ''
  const rules: string[] = []
  if (spec.productName?.trim()) {
    rules.push(`- 锁定产品名称：info.name 必须严格填写为「${spec.productName.trim()}」，禁止擅自改名或替换成其他名称。`)
  }
  if (!engineId || engineId === 'quiz') {
    if (spec.questionCount && spec.questionCount > 0) {
      rules.push(`- 题目数量：config.questions 必须恰好包含 ${spec.questionCount} 道题。`)
    }
    if (spec.minOptions && spec.minOptions >= 2) {
      rules.push(`- 每题选项数：每道题至少提供 ${spec.minOptions} 个差异化选项（严禁只生成 2 个 A/B 选项）。`)
    }
    if (spec.resultCount && spec.resultCount > 0) {
      rules.push(`- 结果数量：config.results 必须恰好包含 ${spec.resultCount} 个差异化结果。`)
    }
    if (spec.storyMinChars && spec.storyMinChars > 0) {
      const ceiling = spec.storyMaxChars && spec.storyMaxChars >= spec.storyMinChars
        ? `${spec.storyMinChars}–${spec.storyMaxChars}`
        : `不少于 ${spec.storyMinChars}`
      rules.push(`- 结果描述字数：每个结果的 story 字段内容必须充实具体，达到 ${ceiling} 字（严禁敷衍写成三四十字）。`)
    }
    if (spec.customResultFields?.length) {
      const fields = spec.customResultFields.slice(0, reportLabelSlots.length)
      const mapping = fields.map((name, index) => `${reportLabelSlots[index]}="${name}"`).join('、')
      rules.push(
        `- 必填结果字段映射：必须在 config.reportLabels 中设置 ${mapping}，并且 config.results 中的每一个结果都必须在对应属性（${fields.map((_, i) => reportLabelSlots[i]).join('、')}）填写贴合该结果的真实具体内容（每项不少于 4 字，严禁留空）。`
      )
    }
  }
  if (!rules.length) return ''
  return ['【必须严格满足的结构化规格（系统将自动逐项校验）】', ...rules].join('\n')
}

export function applyAndVerifyAssistantSpec(project: Project, spec?: AssistantSpec): Project {
  if (!spec) return project
  let working = project
  const lockedName = spec.productName?.trim()
  if (lockedName && working.info.name.trim() !== lockedName) {
    working = { ...working, info: { ...working.info, name: lockedName } }
  }
  if (working.engineId !== 'quiz') return working

  const { questions, results } = working.config
  if (spec.questionCount && spec.questionCount > 0 && questions.length !== spec.questionCount) {
    throw new Error(`题目数量不符合要求：要求 ${spec.questionCount} 道题，实际生成了 ${questions.length} 道。`)
  }
  if (spec.minOptions && spec.minOptions >= 2) {
    for (let i = 0; i < questions.length; i++) {
      if (questions[i].options.length < spec.minOptions) {
        throw new Error(`第 ${i + 1} 题「${questions[i].title || '未命名'}」只有 ${questions[i].options.length} 个选项，要求每题至少 ${spec.minOptions} 个选项。`)
      }
    }
  }
  if (spec.resultCount && spec.resultCount > 0 && results.length !== spec.resultCount) {
    throw new Error(`结果数量不符合要求：要求 ${spec.resultCount} 个结果，实际生成了 ${results.length} 个。`)
  }
  if (spec.storyMinChars && spec.storyMinChars > 0) {
    const upperHint = Math.max(spec.storyMaxChars ?? spec.storyMinChars + 40, spec.storyMinChars + 30)
    for (let i = 0; i < results.length; i++) {
      const len = results[i].story.replace(/\s+/g, '').length
      if (len < spec.storyMinChars) {
        throw new Error(`结果「${results[i].name || `第 ${i + 1} 项`}」的描述仅有 ${len} 字，少于要求的 ${spec.storyMinChars} 字，请扩充至 ${spec.storyMinChars}–${upperHint} 字。`)
      }
    }
  }

  if (spec.customResultFields?.length) {
    const requested = spec.customResultFields.map(item => item.trim()).filter(Boolean).slice(0, reportLabelSlots.length)
    const nextLabels: ReportLabels = { ...working.config.reportLabels }
    const usedSlots = new Set<keyof ReportLabels>()
    const missingFields: string[] = []

    for (let idx = 0; idx < requested.length; idx++) {
      const field = requested[idx]
      const matchedKey = allReportLabelKeys.find(key => {
        if (usedSlots.has(key)) return false
        const label = nextLabels[key].trim()
        return label === field || (label.length >= 2 && (label.includes(field) || field.includes(label)))
      })
      if (matchedKey) {
        usedSlots.add(matchedKey)
        if (results.every(result => result[matchedKey].trim().length >= 2)) {
          nextLabels[matchedKey] = field
        } else {
          missingFields.push(field)
        }
        continue
      }

      const slot = reportLabelSlots[idx]
      if (
        slot &&
        !usedSlots.has(slot) &&
        nextLabels[slot].trim() === defaultLabels[slot] &&
        results.every(result => result[slot].trim().length >= 2)
      ) {
        usedSlots.add(slot)
        nextLabels[slot] = field
      } else {
        missingFields.push(field)
      }
    }

    if (missingFields.length > 0) {
      const slotHint = requested.map((name, i) => `${reportLabelSlots[i]}="${name}"`).join('，')
      throw new Error(`结果字段未按要求生成（缺少：${missingFields.join('、')}）。请在 config.reportLabels 设置 ${slotHint}，并在每个结果的对应字段填入具体内容。`)
    }
    working = { ...working, config: { ...working.config, reportLabels: nextLabels } }
  }

  return working
}

export function recommendEngine(brief: string): EngineId {
  const scores = [
    ['quiz', /测试|测验|问卷|人格|画像|测评|量表|quiz|personality/gi],
    ['story', /剧情|小说|分支|结局|冒险|故事|角色扮演|模拟人生|悬疑|interactive story|branching/gi],
    ['utility', /计算器|预算|公式|薪资|转换|换算|工具计费|calculator|bmi|meter/gi],
    ['party', /聚会|桌游|谁是卧底|狼人|身份|发牌|团建|破冰|真心话|大冒险|party|tabletop/gi],
  ] as const
  return scores.map(([id, pattern]) => ({ id, score: [...brief.matchAll(pattern)].length }))
    .sort((a,b) => b.score - a.score)[0].id
}

function forEngine(engineId: EngineId, themes: Theme[]) {
  return draftSchema.extend({
    engineId: z.literal(engineId),
    themeId: z.enum(themes.map(theme => theme.id)),
    config: engineFor(engineId).schema,
  })
}

export function assistantSchema(engineId: EngineId, themes: Theme[]) {
  return z.toJSONSchema(forEngine(engineId, themes), { io: 'input' })
}

export function buildPrompt(brief: string, engineId: EngineId, themes: Theme[], spec?: AssistantSpec) {
  const effectiveSpec = mergeAssistantSpecs(extractImplicitSpec(brief), spec)
  const specPrompt = formatSpecPrompt(effectiveSpec, engineId)
  return [
    '你正在为 Mini Product Factory 生成可编辑的产品配置。只输出一个合法 JSON 对象（键值均使用英文双引号，正文引号用「」），不要加 Markdown、脚本、HTML、解释或 API 设置。',
    `采用 ${engineFor(engineId).name}（${engineId}）。可选主题：${themes.map(theme => theme.id + ' = ' + theme.name).join('；')}。`,
    guidelines[engineId],
    specPrompt,
    '产品名称和介绍必填。可选文本可填空字符串。封面和配图在没有本地位图数据时一律填空字符串。所有引用要在同一个配置中闭合。',
    '产品需求（用户的描述）：', brief.trim(), 'JSON Schema：', JSON.stringify(assistantSchema(engineId, themes), null, 2),
  ].filter(Boolean).join('\n\n')
}

export function buildCreationPrompt(brief: string, themes: Theme[], preferred?: EngineId, spec?: AssistantSpec) {
  const ids = preferred ? [preferred] : engineIds
  const schemas = ids.map(id => forEngine(id, themes).extend({ coverPrompt: z.string().min(1).max(6000) }))
  const schema = z.toJSONSchema(schemas.length === 1 ? schemas[0] : z.union(schemas), { io: 'input' })
  const effectiveSpec = mergeAssistantSpecs(extractImplicitSpec(brief), spec)
  const specPrompt = formatSpecPrompt(effectiveSpec, preferred)
  return [
    '为 Mini Product Factory 生成一套完整的可编辑产品。只返回一个符合 JSON Schema 的合法 JSON 对象（英文双引号，正文引号用「」）。',
    preferred ? `使用 ${engineFor(preferred).name}（${preferred}）。` :
      '按产品的主要交互选择一种引擎。问答画像用 quiz，故事选择和分支结局用 story，公式计算用 utility，聚会桌游与多人互动小游戏用 party。',
    ...ids.map(id => `${id} 的业务规则：${guidelines[id]}`),
    specPrompt,
    `从下列主题中选一个 themeId：${themes.map(theme => theme.id + ' = ' + theme.name).join('；')}。`,
    '写好基础信息、界面文案、交互内容和完整结果，把实际内容写入字段。如需求包含大数量题库（如数十或上百条），请每类输出 8–12 条高质量精选示例以防超出单次返回长度截断 JSON，系统会自动补足。可选项不适用时填空，禁止生成 JavaScript、HTML 或外部 URL。所有资源图片字段留空。',
    'coverPrompt 写成可以直接交给图片模型的中文提示词。描述与需求相符的具体主体、场景、构图、艺术风格、光线、配色及避让元素。使用 3:2 横版，重要内容居中，边缘可裁剪，画面不含文字、标志或水印。',
    '用户的产品需求：', brief.trim(), 'JSON Schema：', JSON.stringify(schema),
  ].filter(Boolean).join('\n\n')
}

export function coverPromptFor(project: Project) {
  const { info, theme } = project
  const subject = [info.subtitle, info.description].filter(value => value.trim()).join('。').slice(0, 650)
  return [
    `为《${info.name.trim().slice(0, 120) || '未命名产品'}》绘制一张${engineFor(project.engineId).name}封面。`,
    subject ? `画面主题：${subject}。` : '围绕产品名称提炼一个清晰的视觉主体。',
    `风格采用${theme.name.slice(0, 100)}，以 ${theme.primary} 为主色，${theme.secondary} 为辅助色，背景参考 ${theme.background}。`,
    '3:2 横版，中间保留清晰主体，边缘可裁剪，适合手机预览和分享。画面不含文字、标志、界面截图或水印。',
  ].join('\n')
}

export function parseAssistantDraft(text: string, themes: Theme[], preferred?: EngineId, spec?: AssistantSpec): Project {
  const raw: unknown = parseModelJson(text, 8_000_000)
  let project: Project
  if (typeof raw === 'object' && raw && 'schemaVersion' in raw) {
    project = parseProject(raw)
  } else {
    const draft = draftSchema.parse(raw)
    if (!isEngineId(draft.engineId)) throw new Error(`请选择支持的引擎：${engineIds.join('、')}。`)
    const theme = themes.find(theme => theme.id === draft.themeId)
    if (!theme) throw new Error('themeId 与当前主题库不匹配。')
    project = parseProject({ ...createAnyProject(draft.engineId, theme), info: draft.info, config: draft.config, coverPrompt: draft.coverPrompt })
  }
  if (preferred && preferred !== project.engineId) throw new Error(`生成配置的引擎为「${engineFor(project.engineId).name}」，请切换生成引擎或修正 JSON。`)
  return applyAndVerifyAssistantSpec(project, spec)
}

export const areas = ['info','content','results','theme'] as const
export type Area = typeof areas[number]
export type Selection = Record<Area, boolean>
export const allSelected: Selection = { info: true, content: true, results: true, theme: true }

export function mergeAssistant(target: Project, draft: Project, selected: Selection): Project {
  if (target.engineId !== draft.engineId) throw new Error('选择性接受要求使用相同引擎。')
  const common = {
    info: selected.info ? draft.info : target.info,
    theme: selected.theme ? draft.theme : target.theme,
    ...(selected.info && draft.coverPrompt !== undefined ? { coverPrompt: draft.coverPrompt } : {}),
  }
  if (target.engineId === 'quiz' && draft.engineId === 'quiz') {
    const content = selected.content ? draft.config : target.config
    const results = selected.results ? draft.config : target.config
    return { ...target, ...common, config: { questions: content.questions, dimensions: content.dimensions,
      results: results.results, reportLabels: results.reportLabels,
      ...(results.storyComposer ? { storyComposer: results.storyComposer } : {}) } }
  }
  if (target.engineId === 'story' && draft.engineId === 'story') {
    const content = selected.content ? draft.config : target.config
    const results = selected.results ? draft.config : target.config
    const nodes = content === results ? content.nodes : [
      ...content.nodes.filter(node => node.type !== 'ending'), ...results.nodes.filter(node => node.type === 'ending'),
    ]
    return { ...target, ...common, config: { ...content, nodes } }
  }
  if (target.engineId === 'utility' && draft.engineId === 'utility') {
    const content = selected.content ? draft.config : target.config
    const result = selected.results ? draft.config.output : target.config.output
    return { ...target, ...common, config: { ...content, output: result } }
  }
  if (target.engineId === 'party' && draft.engineId === 'party') {
    const content = selected.content ? draft.config : target.config
    const outcomes = selected.results ? draft.config.outcomes : target.config.outcomes
    return { ...target, ...common, config: { ...content, outcomes } }
  }
  if (target.engineId === 'custom' && draft.engineId === 'custom') {
    const html = selected.content ? draft.config.html : target.config.html
    const category = selected.results ? draft.config.category : target.config.category
    return { ...target, ...common, config: { category, html } }
  }
  throw new Error('无法合并配置。')
}

export function areaData(project: Project, area: Area) {
  if (area === 'info') return project.info
  if (area === 'theme') return project.theme
  if (project.engineId === 'quiz') return area === 'content' ?
    { questions: project.config.questions, dimensions: project.config.dimensions } :
    { results: project.config.results, reportLabels: project.config.reportLabels }
  if (project.engineId === 'story') return area === 'content' ?
    { variables: project.config.variables, startId: project.config.startId, nodes: project.config.nodes.filter(node => node.type !== 'ending') } :
    { endings: project.config.nodes.filter(node => node.type === 'ending') }
  if (project.engineId === 'party') return area === 'content' ?
    { roles: project.config.roles, prompts: project.config.prompts, rounds: project.config.rounds, turnSeconds: project.config.turnSeconds } :
    project.config.outcomes
  if (project.engineId === 'custom') return area === 'content' ?
    { htmlLength: project.config.html.length } :
    { category: project.config.category }
  return area === 'content' ? { fields: project.config.fields, formulas: project.config.formulas } : project.config.output
}

export function areaSummary(project: Project, area: Area) {
  if (area === 'info') return project.info.name || '未命名产品'
  if (area === 'theme') return project.theme.name
  if (project.engineId === 'quiz') return area === 'content' ?
    `${project.config.questions.length} 道题 · ${project.config.dimensions.length} 个维度` :
    project.config.results.map(result => result.name).join('、') || '暂无结果'
  if (project.engineId === 'story') return area === 'content' ?
    `${project.config.nodes.filter(node => node.type !== 'ending').length} 个剧情节点 · ${project.config.variables.length} 个变量` :
    project.config.nodes.filter(node => node.type === 'ending').map(node => node.name).join('、') || '暂无结局'
  if (project.engineId === 'party') return area === 'content' ?
    `${project.config.roles.length} 类身份 · ${project.config.prompts.length} 张题卡` :
    `${project.config.rounds} 回合 · ${project.config.winMode === 'elimination' ? '投票淘汰' : '积分竞速'}`
  if (project.engineId === 'custom') return area === 'content' ?
    `${Math.max(1, Math.round(project.config.html.length / 1024))} KB HTML` :
    `类别 · ${project.config.category}`
  return area === 'content' ? `${project.config.fields.length} 个输入 · ${project.config.formulas.length} 条公式` :
    [project.config.output.title, ...project.config.output.categories.map(item => item.label)].filter(Boolean).join(' · ')
}
