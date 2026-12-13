import {
  buildCreationPrompt, coverPromptFor, extractImplicitSpec, mergeAssistantSpecs, parseAssistantDraft, type AssistantSpec,
} from '../core/assistant'
import type { EngineId } from '../core/engines/registry'
import type { Project } from '../core/project'
import { checkProject } from '../core/qa'
import type { Theme } from '../core/schema'
import { partyToolboxProduct } from '../data/templates/party-toolbox'
import { requestConfiguration, type ApiSettings } from './completion'

function mergeUniqueStrings(primary: string[], fallback: string[], targetCount: number): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const item of primary) {
    const clean = item.trim()
    if (clean && !seen.has(clean)) { seen.add(clean); out.push(clean) }
  }
  for (const item of fallback) {
    if (out.length >= targetCount) break
    const clean = item.trim()
    if (clean && !seen.has(clean)) { seen.add(clean); out.push(clean) }
  }
  return out
}

function enrichPartyToolbox(project: Project, brief: string): Project {
  if (project.engineId !== 'party') return project
  const wantsToolbox = Boolean(project.config.toolbox?.enabled)
    || /百宝箱|合集|4合1|四合一|真心话.*大冒险.*卧底|默契挑战|随机抽签/.test(brief)
  if (!wantsToolbox) return project

  const base = partyToolboxProduct()
  const baseToolbox = base.config.toolbox!
  const current = project.config.toolbox

  const truths = mergeUniqueStrings(current?.truths ?? [], baseToolbox.truths, 60)
  const dares = mergeUniqueStrings(current?.dares ?? [], baseToolbox.dares, 60)
  const lotteryItems = mergeUniqueStrings(current?.lotteryItems ?? [], baseToolbox.lotteryItems, 24)

  const pairSeen = new Set<string>()
  const undercoverPairs = [...(current?.undercoverPairs ?? [])].filter(p => {
    const key = `${p.civilian.trim()}|${p.spy.trim()}`
    if (!p.civilian.trim() || !p.spy.trim() || pairSeen.has(key)) return false
    pairSeen.add(key)
    return true
  })
  for (const pair of baseToolbox.undercoverPairs) {
    if (undercoverPairs.length >= 60) break
    const key = `${pair.civilian}|${pair.spy}`
    if (!pairSeen.has(key)) { pairSeen.add(key); undercoverPairs.push(pair) }
  }

  const tacitSeen = new Set<string>()
  const tacitQuestions = [...(current?.tacitQuestions ?? [])].filter(q => {
    const key = q.text.trim()
    if (!key || tacitSeen.has(key)) return false
    tacitSeen.add(key)
    return true
  })
  for (const q of baseToolbox.tacitQuestions) {
    if (tacitQuestions.length >= 60) break
    if (!tacitSeen.has(q.text)) { tacitSeen.add(q.text); tacitQuestions.push(q) }
  }

  const wantsWarmOrange = /活力橙|暖白.*橙|橙色/.test(brief)
  const theme = wantsWarmOrange
    ? { ...project.theme, primary: '#f06424', secondary: '#ff9f43', background: '#fffaf3', surface: '#ffffff', textColor: '#2d1e15', buttonText: '#ffffff', border: '#f0d8c0' }
    : project.theme

  return {
    ...project,
    theme,
    config: {
      ...project.config,
      toolbox: {
        enabled: true,
        games: current?.games?.length ? current.games : baseToolbox.games,
        truths,
        dares,
        undercoverPairs,
        tacitQuestions,
        lotteryItems,
      },
    },
  }
}

export async function validateGeneratedProject(raw: string, themes: Theme[], preferred?: EngineId, brief = '', spec?: AssistantSpec) {
  const effectiveSpec = mergeAssistantSpecs(extractImplicitSpec(brief), spec)
  const parsed = parseAssistantDraft(raw, themes, preferred, effectiveSpec)
  const project = brief ? enrichPartyToolbox(parsed, brief) : parsed
  const issues = (await checkProject(project)).filter(issue => issue.level === 'error')
  if (issues.length) throw new Error(issues.slice(0, 5).map(issue => issue.message).join('\n'))
  return { ...project, coverPrompt: project.coverPrompt?.trim() || coverPromptFor(project) }
}

const COMPACT_RETRY_HINT = '上次生成超出了模型最大返回长度限制。请务必精简每类数组条数：每个题库/词对/列表只输出 6–8 条高质量核心原创示例（系统会自动补足完整大题库），文案保持简短，确保在单次返回长度内输出完整、未截断的合法 JSON 对象。'

export async function generateProject({ api, brief, themes, preferred, spec, signal, onRepair, request = requestConfiguration }: {
  api: ApiSettings; brief: string; themes: Theme[]; preferred?: EngineId; spec?: AssistantSpec; signal: AbortSignal
  onRepair?: () => void; request?: typeof requestConfiguration
}) {
  const effectiveSpec = mergeAssistantSpecs(extractImplicitSpec(brief), spec)
  const prompt = buildCreationPrompt(brief, themes, preferred, effectiveSpec)
  let first: string
  try {
    first = await request(api, prompt, signal)
  } catch (error) {
    signal.throwIfAborted()
    if (!/返回长度/.test((error as Error).message)) throw error
    onRepair?.()
    const compact = await request(api, `${prompt}\n\n${COMPACT_RETRY_HINT}`, signal)
    signal.throwIfAborted()
    return await validateGeneratedProject(compact, themes, preferred, brief, effectiveSpec)
  }
  signal.throwIfAborted()
  try {
    return await validateGeneratedProject(first, themes, preferred, brief, effectiveSpec)
  } catch (error) {
    signal.throwIfAborted()
    onRepair?.()
    const feedback = error instanceof SyntaxError ? '响应不是有效 JSON。' : (error as Error).message.slice(0, 1500)
    const repaired = await request(api, `${prompt}\n\n上次生成未通过校验。请修复以下问题并重新返回完整配置：\n${feedback}`, signal)
    signal.throwIfAborted()
    return await validateGeneratedProject(repaired, themes, preferred, brief, effectiveSpec)
  }
}
