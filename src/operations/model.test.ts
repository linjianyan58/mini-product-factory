import { describe, expect, it } from 'vitest'
import { differences } from './diff'
import { initialOps, parseOps, recoverTasks, taskSchema } from './model'
import { parseProject } from '../core/project'
import { sampleProduct } from '../data/demo'

describe('V3 数据边界', () => {
  it('独立运营库可往返并拒绝未知版本', () => {
    expect(parseOps(JSON.parse(JSON.stringify(initialOps())))).toEqual(initialOps())
    expect(() => parseOps({ ...initialOps(), schemaVersion: 2 })).toThrow()
  })
  it('运营库写入前后，V1 数据仍可迁移到相同的引擎配置', () => {
    const v1 = sampleProduct()
    const before = parseProject(v1)
    expect(parseProject(JSON.parse(JSON.stringify(before)))).toEqual(before)
    expect(before.config).toHaveProperty('questions')
  })
  it('工作台重载把未完成的生成恢复为可继续的任务，并兼容缺少移动背景图的旧任务', () => {
    const ops = initialOps()
    ops.tasks.push({schemaVersion:1,id:'t',name:'任务',brief:'',createdAt:'2026-01-01T00:00:00.000Z',
      state:'generating',items:[],seriesId:'',sharedCover:false,sharedBackground:false})
    expect(recoverTasks(ops).tasks[0].state).toBe('paused')
    expect(ops.tasks[0].state).toBe('generating')

    const parsedTask = taskSchema.parse({
      schemaVersion:1, id:'legacy', name:'旧任务', brief:'', seriesId:'', sharedCover:false, sharedBackground:true,
      state:'waiting', createdAt:'2026-01-01T00:00:00.000Z', items:[],
      shared:{ themes:[], cover:'', background:'data:image/png;base64,OLD' },
    })
    expect(parsedTask.shared?.mobileBackground).toBe('')
    expect(differences({ mobileBackgroundImage:'' }, { mobileBackgroundImage:'data:image/png;base64,NEW' })[0].field)
      .toBe('移动背景图')
  })
})
