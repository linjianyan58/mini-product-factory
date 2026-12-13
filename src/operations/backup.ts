import { z } from 'zod'
import { parseProject } from '../core/project'
import { parseTemplateLibrary } from '../services/templates'
import { initialThemes, parseThemeLibrary } from '../services/themes'
import type { WorkspaceRecords } from '../services/storage'
import { initialOps, parseOps, recoverTasks } from './model'

export const backupFormat = 'mini-product-factory-workspace'
export const backupState = (records: WorkspaceRecords) => ({
  format:backupFormat,schemaVersion:1,exportedAt:new Date().toISOString(),
  products:records.products ?? [],operations:records['operations-v3'] ?? initialOps(),
  themes:records['theme-library'] ?? initialThemes(),templates:records['template-library'] ?? [],
  taskModels:records['task-models'],
})
const schema = z.strictObject({ format:z.literal(backupFormat),schemaVersion:z.literal(1),exportedAt:z.iso.datetime(),
  products:z.array(z.unknown()),operations:z.unknown(),themes:z.unknown(),templates:z.unknown(),
  taskModels:z.unknown().optional() })
export function parseBackup(input:unknown): WorkspaceRecords {
  const backup = schema.parse(input)
  const products = backup.products.map(parseProject)
  const themes = parseThemeLibrary(backup.themes)
  const templates = parseTemplateLibrary(backup.templates)
  const ops = recoverTasks(parseOps(backup.operations))
  const ids = (items: { id:string }[], label:string) => {
    if (new Set(items.map(item => item.id)).size !== items.length) throw new Error(label + '包含重复 ID。')
  }
  ids(products,'产品');ids(templates,'模板');ids(ops.series,'系列');ids(ops.tasks,'生产任务')
  ids(ops.versions,'版本');ids(ops.reports,'QA 报告');ids(ops.releases,'交付记录');ids(ops.metrics,'经营数据')
  ids(ops.inspirationRuns,'灵感记录')
  ids(ops.inspirationRuns.flatMap(run => run.ideas),'灵感方案')
  for (const task of ops.tasks) ids(task.items,'生产任务子项')
  for (const version of ops.versions) if (version.snapshot.id !== version.productId) throw new Error('发现所属产品不匹配的版本记录。')
  const versions = new Map(ops.versions.map(item => [item.id,item]))
  const reports = new Map(ops.reports.map(item => [item.id,item]))
  for (const release of ops.releases) {
    if (versions.get(release.versionId)?.productId !== release.productId || reports.get(release.reportId)?.productId !== release.productId) {
      throw new Error('发现关联版本或 QA 缺失的交付记录。')
    }
  }
  return { products,'operations-v3':ops,'theme-library':themes,'template-library':templates,'task-models':backup.taskModels }
}

export function mergeLegacyWorkspace(existing:WorkspaceRecords,legacy:WorkspaceRecords):WorkspaceRecords {
  const server = parseBackup(backupState(existing))
  const old = parseBackup(backupState(legacy))
  function append<T extends { id:string }>(first:T[], second:T[]) {
    const saved = new Set(first.map(item => item.id))
    return [...first,...second.filter(item => !saved.has(item.id))]
  }
  const ops = parseOps(server['operations-v3'])
  const previous = parseOps(old['operations-v3'])
  const serverThemes = parseThemeLibrary(server['theme-library'])
  const oldThemes = parseThemeLibrary(old['theme-library'])
  const merged = {
    products:append((server.products as unknown[]).map(parseProject),(old.products as unknown[]).map(parseProject)),
    'theme-library':{ ...serverThemes,custom:append(serverThemes.custom,oldThemes.custom) },
    'template-library':append(parseTemplateLibrary(server['template-library']),parseTemplateLibrary(old['template-library'])),
    'operations-v3':{
      ...ops,series:append(ops.series,previous.series),tasks:append(ops.tasks,previous.tasks),
      reports:append(ops.reports,previous.reports),versions:append(ops.versions,previous.versions),
      releases:append(ops.releases,previous.releases),metrics:append(ops.metrics,previous.metrics),
      inspirationRuns:append(ops.inspirationRuns,previous.inspirationRuns),
      metadata:{ ...previous.metadata,...ops.metadata },marketing:{ ...previous.marketing,...ops.marketing },
    },
    'task-models':server['task-models'] ?? old['task-models'],
  }
  return parseBackup(backupState(merged))
}
