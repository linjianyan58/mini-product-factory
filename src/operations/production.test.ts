import { expect, it } from 'vitest'
import { defaultTheme } from '../data/themes'
import { createProject } from '../core/project'
import { barePlan, newSeries, newTask, parsePlans, planningPrompt, stageDraft, taskState } from './production'
import { zipArchive } from './zip'

it('validates structured plans and preserves an independent visual preset and planned engine at staging', () => {
  const plan = { ...barePlan(defaultTheme.id), name:'分支故事', positioning:'短篇', audience:'通勤者', gameplay:'路线选择', distinction:'不同结局', engine:'story' as const }
  expect(parsePlans({ plans:[plan] },[defaultTheme])).toEqual([plan])
  expect(() => parsePlans([plan,plan],[defaultTheme])).toThrow('方案名称重复')
  expect(() => parsePlans([{ ...plan, themeId:'missing' }],[defaultTheme])).toThrow('未知主题')
  expect(planningPrompt('系列',2,[defaultTheme])).toContain('"plans"')
  const task = newTask('试产','不同路线',[plan],{ seriesId:'series',sharedCover:true,sharedBackground:false })
  const series = { ...newSeries(), cover:'cover from series' }
  const result = stageDraft(createProject('story'),task.items[0],task,[defaultTheme],series)
  expect(result).toMatchObject({ id:task.items[0].id, status:'draft', engineId:'story', info:{ name:plan.name, cover:series.cover } })
  expect(taskState([{ ...task.items[0], state:'failed' }])).toBe('partial')

  const dualTheme = { ...defaultTheme, backgroundImage:'data:image/png;base64,BG1', mobileBackgroundImage:'data:image/png;base64,BG2' }
  const sharedTask = newTask('系列共享双背景','测试',[plan],{
    seriesId:'series', sharedCover:false, sharedBackground:true,
    shared:{ themes:[dualTheme], cover:'', background:dualTheme.backgroundImage, mobileBackground:dualTheme.mobileBackgroundImage,
      components:{ brand:'品牌', disclaimer:'声明', button:'outline', card:'soft', resultCard:'plain' } },
  })
  const stagedDual = stageDraft(createProject('story'),sharedTask.items[0],sharedTask,[dualTheme],{ ...newSeries(), themeId:dualTheme.id })
  expect(stagedDual.theme.backgroundImage).toBe(dualTheme.backgroundImage)
  expect(stagedDual.theme.mobileBackgroundImage).toBe(dualTheme.mobileBackgroundImage)
  expect(stagedDual.theme.button).toBe('outline')
  expect(stagedDual.info.brand).toBe('品牌')
})
it('writes a UTF-8 ZIP with file and central records and rejects duplicate paths', async () => {
  const result = new DataView(await zipArchive([{ name:'商品.html',content:'hello' }]).arrayBuffer())
  expect(result.getUint32(0,true)).toBe(0x04034b50)
  expect(result.getUint16(6,true) & 0x800).toBe(0x800)
  expect(result.getUint32(result.byteLength-22,true)).toBe(0x06054b50)
  expect(() => zipArchive([{name:'same',content:'1'},{name:'same',content:'2'}])).toThrow()
})
