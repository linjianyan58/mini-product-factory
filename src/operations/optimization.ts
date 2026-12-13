import { z } from 'zod'
import { quizConfigSchema } from '../core/engines/registry'
import { storySchema } from '../core/engines/story/schema'
import { utilitySchema } from '../core/engines/utility/schema'
import { parseProject, type Project } from '../core/project'
import { checkProject } from '../core/qa'
import { extractJson } from './production'

type Path = (string | number)[]
type Target = { key: string; label: string; path: Path; schema: z.ZodType; append?: boolean }
const strings = (...fields: string[]) => z.strictObject(Object.fromEntries(fields.map(field => [field,z.string().max(12_000)])))
const quizQuestion = quizConfigSchema.shape.questions.element
const quizResult = quizConfigSchema.shape.results.element
const storyNode = storySchema.shape.nodes.element
const utilityField = utilitySchema.shape.fields.element

export function optimizationTargets(project: Project): Target[] {
  const targets: Target[] = [{ key:'intro', label:'产品介绍和内容风格', path:['info'], schema:strings('name','subtitle','description','opening','instructions','resultNote','disclaimer') }]
  const add = (label: string, schema: z.ZodType, ...path: Path) => targets.push({ key:path.join('.'),label,path,schema })
  if (project.engineId === 'quiz') {
    project.config.questions.forEach((q,i) => add(`第 ${i+1} 题 · ${q.title}`, quizQuestion.pick({ title:true,description:true }).extend({
      options: z.array(quizQuestion.shape.options.element.omit({ image:true })).min(2).max(50),
    }).strict(), 'config','questions',i))
    project.config.results.forEach((result,i) => add(`结果故事和文案 · ${result.name}`,
      quizResult.omit({ image:true,id:true,profile:true,weights:true }).strict(),'config','results',i))
    targets.push({ key:'add-result',label:'新增测验结果（含画像和权重）',path:['config','results'],schema:quizResult.omit({image:true}).strict(),append:true })
  } else if (project.engineId === 'story') {
    project.config.nodes.forEach((node,i) => add(`${node.type === 'ending' ? '结局文案' : '剧情和交互'} · ${node.name}`,
      node.type === 'ending' ? strings('name','text') : storyNode.pick({ name:true,text:true,next:true,options:true,rules:true }).strict(),'config','nodes',i))
  } else if (project.engineId === 'party') {
    project.config.roles.forEach((role,i) => add(`身份角色 · ${role.name}`,strings('name','secretWord','hint','description'),'config','roles',i))
    project.config.prompts.forEach((prompt,i) => add(`题库卡片 · ${prompt.category || i + 1}`,strings('category','text'),'config','prompts',i))
    add('胜负结算文案',strings('civilianWin','spyWin','pointsWin','draw'),'config','outcomes')
  } else if (project.engineId === 'custom') {
    // Custom HTML products only optimize product info through the standard intro target above.
  } else {
    project.config.fields.forEach((field,i) => add(`输入说明 · ${field.label}`,utilityField.pick({ label:true, description:true, placeholder:true }).strict(),'config','fields',i))
    add('计算结果说明',strings('title','description','advice'),'config','output')
    project.config.formulas.forEach((formula,i) => add(`计算规则 · ${formula.label}`,utilitySchema.shape.formulas.element.omit({id:true}).strict(),'config','formulas',i))
    project.config.output.categories.forEach((category,i) => add(`结果分类 · ${category.label}`,strings('label','description','advice'),'config','output','categories',i))
  }
  return targets
}
type Scope = Record<string,unknown>
const locate = (source: unknown, path: Path) => path.reduce<unknown>((value,key) => (value as Scope)[key],source)
const withoutImages = (value: unknown) => JSON.parse(JSON.stringify(value,(_key,entry) =>
  typeof entry === 'string' && entry.startsWith('data:image/') ? '' : entry)) as unknown

export function optimizationPrompt(project: Project, target: Target, brief: string) {
  const related = project.engineId === 'quiz'
    ? { dimensions:project.config.dimensions, results:project.config.results.map(({id,name,profile,weights}) => ({ id,name,profile,weights })),
      questionTitles:project.config.questions.map(q => q.title) }
    : project.engineId === 'story' ? { nodes:project.config.nodes.map(({id,name,type}) => ({id,name,type})),variables:project.config.variables }
    : project.engineId === 'party' ? { roles:project.config.roles.map(({id,name,team}) => ({id,name,team})), rounds:project.config.rounds, winMode:project.config.winMode }
    : project.engineId === 'custom' ? { category:project.config.category, customHtml:true }
    : { fields:project.config.fields.map(({id,label,kind,min,max}) => ({id,label,kind,min,max})), formulas:project.config.formulas }
  return [
    '为数字产品优化一个选定范围。仅返回与 Schema 一致的 JSON 对象，顶层字段 patch。可用所给摘要检查重复内容和结果区分度。保留已有选项、引用和 ID，除非用户要求在选定范围内变更。',
    '目标范围：' + target.label + '。需求：' + brief.trim(), '产品摘要：' + project.info.description,
    '当前范围：' + JSON.stringify(withoutImages(locate(project,target.path))).slice(0,28_000),
    '必要引用：' + JSON.stringify(related).slice(0,15_000),
    JSON.stringify(z.toJSONSchema(z.strictObject({ patch:target.schema }), { io:'input' })),
  ].join('\n\n')
}
export async function proposeOptimization(project: Project, target: Target, raw: string) {
  if (raw.length > 250_000) throw new Error('修改内容过大。')
  const patch = z.strictObject({ patch:target.schema }).parse(extractJson(raw)).patch as Scope
  const working = structuredClone(project)
  const parent = locate(working,target.path.slice(0,-1)) as Scope
  const key = target.path.at(-1)!
  const old = parent[key]
  if (target.append) parent[key] = [...old as Scope[],{ ...patch,image:'' }]
  else {
    const options = (old as Scope).options as Scope[] | undefined
    if (options && project.engineId === 'quiz' && Array.isArray(patch.options)) {
      patch.options = (patch.options as Scope[]).map(option => ({
        ...option,image:options.find(existing => existing.id === option.id)?.image ?? '',
      }))
    }
    parent[key] = { ...old as Scope,...patch }
  }
  const revised = parseProject(working)
  const [issues, original] = await Promise.all([checkProject(revised),checkProject(project)])
  const newErrors = issues.filter(issue => issue.level === 'error' && !original.some(entry =>
    entry.level === 'error' && entry.message === issue.message && entry.target === issue.target && entry.section === issue.section))
  if (newErrors.length) throw new Error(newErrors.map(issue => issue.message).join('\n'))
  return { revised, before:locate(project,target.path), after:locate(revised,target.path), issues }
}
