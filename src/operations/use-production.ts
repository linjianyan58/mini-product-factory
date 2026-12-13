import { useEffect, useRef, useState } from 'react'
import { modelConfigured, type ApiSettings } from '../services/completion'
import { generateProject, validateGeneratedProject } from '../services/product-generation'
import type { Project } from '../core/project'
import type { Theme } from '../core/schema'
import { itemBrief, stageDraft, taskState, themesForItem } from './production'
import type { Task, TaskItem } from './model'
import type { OpsStore } from './workspace'

export type ProductionProgress = {
  taskId: string
  itemName: string
  index: number
  total: number
  phase: 'generating' | 'repairing'
}

export function useProduction(ops: OpsStore, api: ApiSettings, themes: Theme[]) {
  const active = useRef<{ id: string; controller: AbortController }>()
  const [activeId, setActiveId] = useState('')
  const [progress, setProgress] = useState<ProductionProgress>()
  const [error, setError] = useState('')
  useEffect(() => () => active.current?.controller.abort(), [])
  const edit = (id: string, transform: (task: Task) => Task) => ops.update(value => ({
    ...value, tasks: value.tasks.map(task => task.id === id ? transform(task) : task),
  }))
  const itemEdit = (id: string, itemId: string, next: Partial<TaskItem>, state?: Task['state']) =>
    edit(id, task => ({ ...task, state: state ?? task.state,
      items: task.items.map(item => item.id === itemId ? { ...item, ...next } : item),
    }))
  function candidate(draft: Project, task: Task, item: TaskItem) {
    return stageDraft(draft, item, task, themes, ops.read().series.find(series => series.id === task.seriesId))
  }

  async function start(id: string, retry = false) {
    if (active.current) return
    setError('')
    if (!modelConfigured(api)) { setError('当前没有可用的文字模型。可复制单项提示词，再粘贴配置进行审核。'); return }
    const task = ops.read().tasks.find(entry => entry.id === id)
    if (!task || task.state === 'cancelled') return
    const pending = task.items.filter(item => item.state === (retry ? 'failed' : 'pending'))
    if (!pending.length) return
    const controller = new AbortController()
    active.current = { id, controller }
    setActiveId(id)
    try {
      if (!await edit(id, current => ({ ...current, state:'generating',
        items: current.items.map(item => retry && item.state === 'failed' ? { ...item, state:'pending', error:'' } : item) }))) {
        throw new Error('任务无法保存，请重试。')
      }
      for (const [index, item] of pending.entries()) {
        if (controller.signal.aborted) break
        setProgress({ taskId: id, itemName: item.name || `产品 ${index + 1}`, index: index + 1, total: pending.length, phase: 'generating' })
        if (!await itemEdit(id, item.id, { state:'generating', error:'' })) throw new Error('任务进度无法保存。')
        try {
          const draft = await generateProject({
            api,
            themes:themesForItem(task,item,themes),
            preferred:item.engine,
            brief:itemBrief(task,item),
            signal:controller.signal,
            onRepair: () => setProgress(prev => prev && prev.taskId === id ? { ...prev, phase: 'repairing' } : prev),
          })
          if (controller.signal.aborted) break
          if (!await itemEdit(id,item.id,{ state:'review', draft:candidate(draft,task,item) })) throw new Error('生成结果无法保存。')
        } catch (cause) {
          if (controller.signal.aborted) break
          const message = (cause as Error).message.slice(0, 1800)
          if (!await itemEdit(id,item.id,{ state:'failed', error:message })) throw new Error('任务错误无法保存。')
        }
      }
      if (!controller.signal.aborted && !await edit(id, current => ({ ...current, state:taskState(current.items) }))) {
        throw new Error('任务状态无法保存，请重试。')
      }
    } catch (cause) {
      setError((cause as Error).message)
      await edit(id, current => ({ ...current, state:'paused', items:current.items.map(item =>
        item.state === 'generating' ? { ...item, state:'pending' } : item) }))
    } finally {
      active.current = undefined
      setActiveId('')
      setProgress(undefined)
    }
  }

  async function stop(id: string, cancel: boolean) {
    if (active.current?.id === id) active.current.controller.abort()
    if (!await edit(id, task => task.state === 'complete' || task.state === 'cancelled' ? task : ({ ...task, state:cancel ? 'cancelled' : 'paused',
      items:task.items.map(item => item.state === 'generating' ? { ...item, state:'pending' } : item) }))) {
      setError('无法保存任务的暂停或取消状态，请重试。')
    }
  }

  async function importItem(id: string, itemId: string, text: string) {
    const task = ops.read().tasks.find(entry => entry.id === id)
    const item = task?.items.find(entry => entry.id === itemId)
    if (!task || !item || active.current?.id === id || task.state === 'cancelled' || item.state === 'done') return
    const draft = await validateGeneratedProject(text, themesForItem(task,item,themes), item.engine)
    if (!await edit(id, current => {
      if (current.state === 'generating' || current.state === 'cancelled') return current
      const items = current.items.map(entry => entry.id === itemId && entry.state !== 'done'
        ? { ...entry, state:'review' as const, error:'', draft:candidate(draft,task,item) } : entry)
      return { ...current, items, state:taskState(items) }
    })) throw new Error('草稿无法保存。')
  }
  return { start, stop, importItem, activeId, progress, error }
}
