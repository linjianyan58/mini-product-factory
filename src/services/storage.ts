import { parseProject, type Project } from '../core/project'
import { clearWorkspaceCache, hostedStorage, readServerProducts, readServerRecord, workspaceRequest, writeServerProducts, writeServerRecord } from './server-workspace'

const legacyKeys = ['products','operations-v3','theme-library','template-library'] as const
const workspaceKeys = [...legacyKeys,'task-models'] as const
export type WorkspaceRecords = Record<typeof legacyKeys[number],unknown> & { 'task-models'?:unknown }
export type WorkspaceSnapshot = { records:WorkspaceRecords; revisions:Record<string,number> }
const previewState = new Map<string,unknown>()
let previewRecovery:WorkspaceRecords | undefined

export async function readRecord(key:string,signal?:AbortSignal,force = false) {
  return hostedStorage ? readServerRecord(key,signal,{ force }) : previewState.get(key)
}
export async function writeRecord(key:string,value:unknown) {
  if (hostedStorage) await writeServerRecord(key,value)
  else previewState.set(key,structuredClone(value))
}

export const serverSnapshot = (previous = false) => workspaceRequest<WorkspaceSnapshot>(previous ? '?previous=1' : '')
export async function saveServerWorkspace(next:WorkspaceRecords,snapshot:WorkspaceSnapshot) {
  const { revisions } = snapshot
  const records = { ...next, 'task-models':next['task-models'] ?? snapshot.records['task-models'] ?? {} }
  const result = await workspaceRequest('',{ records,revisions:Object.fromEntries(workspaceKeys.map(key => [key,revisions[key] ?? 0])) })
  await clearWorkspaceCache()
  return result
}
export async function readWorkspace(previous = false):Promise<WorkspaceRecords | undefined> {
  if (hostedStorage) {
    const { records } = await serverSnapshot(previous)
    return previous && !Object.keys(records).length ? undefined : records
  }
  return previous ? previewRecovery : Object.fromEntries(workspaceKeys.map(key => [key,previewState.get(key)])) as WorkspaceRecords
}
export async function replaceWorkspace(next:WorkspaceRecords) {
  if (hostedStorage) { await saveServerWorkspace(next,await serverSnapshot()); return }
  previewRecovery = await readWorkspace()
  for (const key of workspaceKeys) previewState.set(key,structuredClone(next[key]))
}

export async function readLegacyWorkspace() {
  const db = await new Promise<IDBDatabase>((resolve,reject) => {
    const request = indexedDB.open('mini-product-factory')
    request.onupgradeneeded = () => request.transaction?.abort()
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  }).catch(() => undefined)
  if (!db) return undefined
  try {
    const store = db.transaction('workspace').objectStore('workspace')
    const entries = await Promise.all(legacyKeys.map(key => new Promise<[string,unknown]>((resolve,reject) => {
      const request = store.get(key)
      request.onsuccess = () => resolve([key,request.result])
      request.onerror = () => reject(request.error)
    })))
    const records = Object.fromEntries(entries) as WorkspaceRecords
    try {
      const models = localStorage.getItem('mpf-text-task-models-v1')
      if (models) records['task-models'] = JSON.parse(models)
    } catch { /* Older preferences are optional. */ }
    return Object.values(records).some(value => value !== undefined) ? records : undefined
  } finally { db.close() }
}

export async function storedProducts(signal?:AbortSignal,force = false):Promise<Project[] | undefined> {
  if (hostedStorage) return readServerProducts(signal, { force, parse: parseProject })
  const value = await readRecord('products',signal)
  if (value === undefined) return undefined
  if (!Array.isArray(value)) throw new Error('产品库数据格式无效。')
  return value.map(parseProject)
}
export const persistProducts = (products:Project[]) =>
  hostedStorage ? writeServerProducts(products) : writeRecord('products',products)
