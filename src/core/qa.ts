import { parseProject, type Project } from './project'
import { engineFor } from './engines/registry'
import { imagePattern } from './schema'
import type { ImageRef, Issue } from './validation'

export async function checkProject(project: Project): Promise<Issue[]> {
  try { parseProject(project) } catch (error) {
    return [{ level: 'error', section: 'info', message: String((error as Error).message) }]
  }
  const engine = engineFor(project.engineId)
  const issues = engine.validate(project)
  if (!engine.runtime.trim()) issues.push({ level: 'error', section: 'export', message: '当前引擎的发布运行时缺失。' })
  const images: ImageRef[] = [
    { url: project.info.cover, section: 'info', label: '产品封面', target: 'info-cover' },
    { url: project.theme.backgroundImage, section: 'theme', label: '页面背景 · 横版', target: 'theme-background' },
    { url: project.theme.mobileBackgroundImage, section: 'theme', label: '页面背景 · 移动竖版', target: 'theme-mobile-background' },
    ...engine.images(project),
  ]
  const add = (field: ImageRef, message: string) => {
    if (!issues.some(issue => issue.section === field.section && issue.target === field.target && issue.message.includes(field.label))) {
      issues.push({ level: 'error', section: field.section, target: field.target, message: field.label + message })
    }
  }
  if (!project.info.name.trim() && !issues.some(issue => issue.target === 'info-name')) issues.push({ level: 'error', section: 'info', target: 'info-name', message: '请填写产品名称。' })
  if (!project.info.description.trim() && !issues.some(issue => issue.target === 'info-description')) issues.push({ level: 'error', section: 'info', target: 'info-description', message: '请填写产品介绍。' })
  const decoded = new Map<string, Promise<boolean>>()
  await Promise.all(images.map(async item => {
    if (!item.url) return
    if (!imagePattern.test(item.url)) { add(item, '必须使用本地内嵌位图。'); return }
    if (!decoded.has(item.url)) {
      const image = new Image()
      image.src = item.url
      decoded.set(item.url, image.decode().then(() => true, () => false))
    }
    if (!await decoded.get(item.url)) add(item, '无法解码，请重新上传。')
  }))
  return issues
}
