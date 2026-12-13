import { expect, it } from 'vitest'
import { lanternProduct } from '../data/templates/story'
import { deliver, snapshot } from './delivery'
import { now, recordId, type Report } from './model'
import { fingerprint, fullCheck, storyScenarios } from './quality-lab'

it('replays witnesses for each attainable story ending and verifies the simulated state', () => {
  const product = lanternProduct()
  const result = storyScenarios(product.config)
  const endings = new Set(product.config.nodes.filter(node => node.type === 'ending').map(node => node.id))
  expect(new Set(result.scenarios.map(entry => entry.state.id).filter(id => endings.has(id)))).toEqual(endings)
  expect(result.branches).toBeGreaterThanOrEqual(2)
  expect(result.scenarios.some(entry => Object.values(entry.state.values).some(value => value !== 0))).toBe(true)
})
it('gates release by the exact exported file and rejects stale and failed reports', async () => {
  const project = lanternProduct()
  const hash = await fingerprint(project)
  const report: Report = { ...recordId(),productId:project.id,projectFingerprint:hash,createdAt:now(),
    checks:[{ name:'播放器启动及网络隔离',status:'passed',details:'',fix:'',impact:'',reproduction:'' }] }
  expect(fullCheck(report)).toBe(true)
  const result = await deliver(snapshot(project,'1.0','初版'),report,'html')
  expect(result.record.sha256).toBe(hash)
  const revised = { ...project,info:{ ...project.info,name:'更新后的名称' } }
  await expect(deliver(snapshot(revised,'1.1','改名'),report,'html')).rejects.toThrow('未通过 QA')
  report.checks[0].status='error'
  await expect(deliver(snapshot(project,'1.0','初版'),report,'html')).rejects.toThrow('未通过 QA')
})
