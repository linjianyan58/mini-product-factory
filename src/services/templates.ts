import { z } from 'zod'
import { freshCopy, migrateQuiz, parseProject, type Project } from '../core/project'
import { undercoverTeaPartyProduct } from '../data/templates/party'
import { partyToolboxProduct } from '../data/templates/party-toolbox'
import { werewolfProduct } from '../data/templates/party-werewolf'
import { personalityProduct, relationshipProduct, wealthProduct } from '../data/templates/quiz'
import { adventureProduct, cyberMysteryProduct, lanternProduct } from '../data/templates/story'
import { bmiProduct, budgetProduct, fireProduct } from '../data/templates/utility'

export const builtInTemplateCount = 13

const shell = z.object({ schemaVersion: z.literal(1), id: z.string().min(1), name: z.string().min(1),
  category: z.string().min(1), description: z.string(), project: z.unknown() })
export type Template = Omit<z.infer<typeof shell>, 'project'> & { project: Project }
export const parseTemplate = (input: unknown): Template => {
  const record = shell.parse(input)
  return { ...record, project: parseProject(record.project) }
}
export const parseTemplateLibrary = (input: unknown): Template[] => z.array(z.unknown()).parse(input).map(parseTemplate)
export const initialTemplates = (): Template[] => []

function item(id: string, name: string, category: string, project: Project): Template {
  return { schemaVersion: 1, id, name, category, description: project.info.description, project }
}
export function newTemplate(project: Project, name = project.info.name): Template {
  return item(crypto.randomUUID(), name.trim() || '未命名模板', '自定义', freshCopy(project))
}

export async function builtInTemplates(): Promise<Template[]> {
  const [{ sampleProduct }, covers] = await Promise.all([import('../data/demo'), import('../data/templates/cover-art')])
  const archive = migrateQuiz(sampleProduct())
  const withCover = (project: Project, cover: string): Project => ({ ...project, info: { ...project.info, cover } })
  return [
    item('personality','人格类型测试','人格与关系',personalityProduct()),
    item('relationship','恋爱心理测试','人格与关系',withCover(relationshipProduct(), covers.conversation)),
    item('wealth','搞钱天赋与副业测评','商业与搞钱',wealthProduct()),
    item('archive','前世今生测试','沉浸测试',archive),
    item('lantern','多结局互动故事','互动叙事',withCover(lanternProduct(), covers.lantern)),
    item('adventure','分支选择冒险','互动叙事',withCover(adventureProduct(), covers.valley)),
    item('cyber-mystery','悬疑奇幻记忆当铺','互动叙事',cyberMysteryProduct()),
    item('bmi','BMI 与代谢健康看板','计算工具',bmiProduct()),
    item('budget','预算计算器','计算工具',budgetProduct()),
    item('fire','FIRE 财务自由测算器','计算工具',fireProduct()),
    item('party-tea','茶席谁是卧底','聚会游戏',undercoverTeaPartyProduct()),
    item('party-toolbox','聚会游戏百宝箱（4合1）','聚会游戏',partyToolboxProduct()),
    item('party-werewolf','月夜狼人杀（免法官联机）','聚会游戏',werewolfProduct()),
  ]
}
