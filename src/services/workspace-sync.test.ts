import { describe, expect, it } from 'vitest'
import { createAnyProject, parseProject } from '../core/project'
import { initialOps, type Marketing, type Ops } from '../operations/model'
import { createWorkspaceSyncClient } from './server-workspace'
import { createMemoryWorkspaceCache, type WorkspaceCache } from './workspace-cache'

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers },
  })
}

describe('工作区增量同步与本地缓存', () => {
  it('首次全量拉取后写入本地镜像，无变化刷新仅请求 manifest', async () => {
    const p1 = { ...createAnyProject('quiz'), info: { ...createAnyProject('quiz').info, name: '产品一' } }
    const p2 = { ...createAnyProject('story'), info: { ...createAnyProject('story').info, name: '产品二' } }
    const opsData = { series: [], tasks: [] }
    const cache = createMemoryWorkspaceCache()
    const calls: string[] = []

    const transport: typeof fetch = async (input, init) => {
      const url = String(input)
      calls.push(url)
      if (url === '/api/workspace/manifest') {
        return jsonResponse({
          records: {
            products: { revision: 3, cacheTag: 'tag-p-3' },
            'operations-v3': { revision: 2, cacheTag: 'tag-ops-2' },
          },
          products: [
            { id: p1.id, engineId: p1.engineId, updatedAt: p1.updatedAt, info: { name: p1.info.name }, hash: 'h1' },
            { id: p2.id, engineId: p2.engineId, updatedAt: p2.updatedAt, info: { name: p2.info.name }, hash: 'h2' },
          ],
        })
      }
      if (url === '/api/workspace/products/batch') {
        const body = JSON.parse(String(init?.body)) as { ids: string[] }
        expect(body.ids).toEqual([p1.id, p2.id])
        return jsonResponse({
          revision: 3,
          cacheTag: 'tag-p-3',
          items: [
            { id: p1.id, hash: 'h1', value: p1 },
            { id: p2.id, hash: 'h2', value: p2 },
          ],
        })
      }
      if (url === '/api/workspace/record?key=operations-v3') {
        return jsonResponse({ revision: 2, value: opsData }, 200, { 'X-Workspace-Cache-Tag': 'tag-ops-2' })
      }
      throw new Error('Unexpected fetch: ' + url)
    }

    const client1 = createWorkspaceSyncClient(cache, transport)
    const [loadedProducts, loadedOps, catalog] = await Promise.all([
      client1.readServerProducts(undefined, { parse: parseProject }),
      client1.readServerRecord('operations-v3'),
      client1.readProductCatalog(),
    ])
    expect(loadedProducts).toHaveLength(2)
    expect(loadedOps).toEqual(opsData)
    expect(catalog.map(item => item.id)).toHaveLength(2)
    expect(calls.filter(url => url === '/api/workspace/manifest')).toHaveLength(1)
    expect(calls.filter(url => url === '/api/workspace/products/batch')).toHaveLength(1)
    expect(calls.filter(url => url.startsWith('/api/workspace/record'))).toHaveLength(1)

    calls.length = 0
    const client2 = createWorkspaceSyncClient(cache, transport)
    const [reloadedProducts, reloadedOps] = await Promise.all([
      client2.readServerProducts(undefined, { parse: parseProject }),
      client2.readServerRecord('operations-v3'),
    ])
    expect(reloadedProducts?.map(item => item.info.name)).toEqual(['产品一', '产品二'])
    expect(reloadedOps).toEqual(opsData)
    expect(calls).toEqual(['/api/workspace/manifest'])
  })

  it('部分产品变更、新增与删除时仅拉取差异产品，并清理已删缓存', async () => {
    const p1 = createAnyProject('quiz')
    p1.info.name = '保持不变'
    const p2Old = createAnyProject('story')
    p2Old.info.name = '旧版剧情'
    const p2New = { ...p2Old, info: { ...p2Old.info, name: '新版剧情' } }
    const pDeleted = createAnyProject('utility')
    const pAdded = createAnyProject('party')
    pAdded.info.name = '新增聚会'

    const cache = createMemoryWorkspaceCache()
    await cache.applyProductChanges(
      [
        { id: p1.id, hash: 'h1', value: p1 },
        { id: p2Old.id, hash: 'h2-old', value: p2Old },
        { id: pDeleted.id, hash: 'h-del', value: pDeleted },
      ],
      [],
      { name: 'products', productsRevision: 1, productsCacheTag: 't1', productOrder: [p1.id, p2Old.id, pDeleted.id] },
    )

    const requestedIds: string[] = []
    const client = createWorkspaceSyncClient(cache, async (input, init) => {
      const url = String(input)
      if (url === '/api/workspace/manifest') {
        return jsonResponse({
          records: { products: { revision: 2, cacheTag: 't2' } },
          products: [
            { id: pAdded.id, engineId: pAdded.engineId, updatedAt: pAdded.updatedAt, info: { name: pAdded.info.name }, hash: 'h-add' },
            { id: p1.id, engineId: p1.engineId, updatedAt: p1.updatedAt, info: { name: p1.info.name }, hash: 'h1' },
            { id: p2New.id, engineId: p2New.engineId, updatedAt: p2New.updatedAt, info: { name: p2New.info.name }, hash: 'h2-new' },
          ],
        })
      }
      if (url === '/api/workspace/products/batch') {
        const body = JSON.parse(String(init?.body)) as { ids: string[] }
        requestedIds.push(...body.ids)
        return jsonResponse({
          revision: 2,
          cacheTag: 't2',
          items: [
            { id: pAdded.id, hash: 'h-add', value: pAdded },
            { id: p2New.id, hash: 'h2-new', value: p2New },
          ],
        })
      }
      throw new Error('Unexpected fetch: ' + url)
    })

    const result = await client.readServerProducts(undefined, { parse: parseProject })
    expect(requestedIds).toEqual([pAdded.id, p2New.id])
    expect(result?.map(item => item.info.name)).toEqual(['新增聚会', '保持不变', '新版剧情'])

    const cachedAfter = await cache.getAllProducts()
    expect(cachedAfter.map(item => item.id).sort()).toEqual([p1.id, p2New.id, pAdded.id].sort())
    expect(cachedAfter.some(item => item.id === pDeleted.id)).toBe(false)
  })

  it('单品增量保存仅上传差异项并刷新缓存，冲突 409 时不污染缓存', async () => {
    const p1 = createAnyProject('quiz')
    p1.info.name = '保留不动'
    const p2 = createAnyProject('story')
    p2.info.name = '待改标题'
    const p3 = createAnyProject('utility')
    p3.info.name = '待删产品'

    const cache = createMemoryWorkspaceCache()
    let serverProducts = [p1, p2, p3]
    let serverRev = 1
    let serverTag = 'tag-1'
    const hashes: Record<string, string> = { [p1.id]: 'h1', [p2.id]: 'h2', [p3.id]: 'h3' }
    let conflictMode = false
    const syncBodies: { revision: number; upserts: string[]; deletes: string[]; order: string[] }[] = []

    const transport: typeof fetch = async (input, init) => {
      const url = String(input)
      if (url === '/api/workspace/manifest') {
        return jsonResponse({
          records: { products: { revision: serverRev, cacheTag: serverTag } },
          products: serverProducts.map(item => ({
            id: item.id, engineId: item.engineId, updatedAt: item.updatedAt, info: { name: item.info.name }, hash: hashes[item.id],
          })),
        })
      }
      if (url === '/api/workspace/products/batch') {
        return jsonResponse({
          revision: serverRev,
          cacheTag: serverTag,
          items: serverProducts.map(item => ({ id: item.id, hash: hashes[item.id], value: item })),
        })
      }
      if (url === '/api/workspace/products/sync') {
        if (conflictMode) return jsonResponse({ error: '另一设备已更新服务器数据。' }, 409)
        const body = JSON.parse(String(init?.body)) as { revision: number; upserts: typeof serverProducts; deletes: string[]; order: string[] }
        syncBodies.push({
          revision: body.revision,
          upserts: body.upserts.map(item => item.id),
          deletes: body.deletes,
          order: body.order,
        })
        serverRev += 1
        serverTag = 'tag-' + serverRev
        const newHashes: Record<string, string> = {}
        for (const item of body.upserts) {
          hashes[item.id] = 'h2-edited'
          newHashes[item.id] = hashes[item.id]
        }
        serverProducts = body.order.map(id => body.upserts.find(item => item.id === id) ?? serverProducts.find(item => item.id === id)!)
        return jsonResponse({ revision: serverRev, cacheTag: serverTag, hashes: newHashes })
      }
      throw new Error('Unexpected fetch: ' + url)
    }

    const client = createWorkspaceSyncClient(cache, transport)
    const initial = (await client.readServerProducts(undefined, { parse: parseProject }))!
    const p2Edited = { ...initial[1], info: { ...initial[1].info, name: '改后标题' } }
    await client.writeServerProducts([initial[0], p2Edited])

    expect(syncBodies).toEqual([{
      revision: 1,
      upserts: [p2.id],
      deletes: [p3.id],
      order: [p1.id, p2.id],
    }])

    const cachedAfter = await cache.getAllProducts()
    expect(cachedAfter.find(entry => entry.id === p2.id)?.hash).toBe('h2-edited')
    expect(cachedAfter.some(entry => entry.id === p3.id)).toBe(false)

    // 紧接着新客户端刷新应直接命中本地缓存（0 次 batch）
    let batchCalled = false
    const clientReload = createWorkspaceSyncClient(cache, async (input, init) => {
      if (String(input) === '/api/workspace/products/batch') batchCalled = true
      return transport(input, init)
    })
    const reloaded = await clientReload.readServerProducts(undefined, { parse: parseProject })
    expect(batchCalled).toBe(false)
    expect(reloaded?.map(item => item.info.name)).toEqual(['保留不动', '改后标题'])

    // 409 冲突不得污染本地缓存
    conflictMode = true
    const p1Conflict = { ...initial[0], info: { ...initial[0].info, name: '冲突标题' } }
    await expect(client.writeServerProducts([p1Conflict, p2Edited])).rejects.toThrow('另一设备已更新')
    const cachedAfterConflict = await cache.getAllProducts()
    expect((cachedAfterConflict.find(entry => entry.id === p1.id)?.value as typeof p1).info.name).toBe('保留不动')
  })

  it('IndexedDB 报错时自动降级直读，遇到 401 时自动清理本地缓存', async () => {
    const p1 = createAnyProject('quiz')
    p1.info.name = '降级可读取'

    const brokenCache: WorkspaceCache = {
      getRecord: async () => { throw new Error('idb blocked') },
      putRecord: async () => { throw new Error('idb blocked') },
      deleteRecord: async () => { throw new Error('idb blocked') },
      getAllProducts: async () => [],
      getProductsMeta: async () => undefined,
      applyProductChanges: async () => {},
      clearProducts: async () => {},
      clear: async () => {},
    }

    const client = createWorkspaceSyncClient(brokenCache, async input => {
      const url = String(input)
      if (url === '/api/workspace/manifest') {
        return jsonResponse({
          records: { products: { revision: 1, cacheTag: 't1' } },
          products: [{ id: p1.id, engineId: p1.engineId, updatedAt: p1.updatedAt, info: { name: p1.info.name }, hash: 'h1' }],
        })
      }
      if (url === '/api/workspace/products/batch') {
        return jsonResponse({ revision: 1, cacheTag: 't1', items: [{ id: p1.id, hash: 'h1', value: p1 }] })
      }
      throw new Error('Unexpected: ' + url)
    })

    const products = await client.readServerProducts(undefined, { parse: parseProject })
    expect(products?.map(item => item.info.name)).toEqual(['降级可读取'])

    const healthyCache = createMemoryWorkspaceCache()
    await healthyCache.putRecord({ key: 'theme-library', revision: 1, cacheTag: 'tt', value: [] })
    const unauthClient = createWorkspaceSyncClient(healthyCache, async () => jsonResponse({ error: '请先登录' }, 401))
    await expect(unauthClient.readServerProducts()).rejects.toThrow()
    await new Promise(resolve => setTimeout(resolve, 10))
    expect(await healthyCache.getRecord('theme-library')).toBeUndefined()
  })

  it('连续高频编辑产品时合并请求队列，只发在途与最新终态两批同步', async () => {
    const p1 = createAnyProject('quiz')
    p1.info.name = '初稿'
    const cache = createMemoryWorkspaceCache()
    let releaseFirstSync: (() => void) | undefined
    const firstSyncStarted = new Promise<void>(resolve => {
      releaseFirstSync = undefined
      void resolve
    })
    let notifyFirstStarted!: () => void
    const firstStarted = new Promise<void>(resolve => { notifyFirstStarted = resolve })
    let releaseFirst!: () => void
    const syncGate = new Promise<void>(resolve => { releaseFirst = resolve })

    let serverRev = 1
    const uploadedNames: string[] = []
    let syncCalls = 0

    const client = createWorkspaceSyncClient(cache, async (input, init) => {
      const url = String(input)
      if (url === '/api/workspace/manifest') {
        return jsonResponse({
          records: { products: { revision: serverRev, cacheTag: 'tag-' + serverRev } },
          products: [{ id: p1.id, engineId: p1.engineId, updatedAt: p1.updatedAt, info: { name: p1.info.name }, hash: 'h0' }],
        })
      }
      if (url === '/api/workspace/products/batch') {
        return jsonResponse({ revision: serverRev, cacheTag: 'tag-' + serverRev, items: [{ id: p1.id, hash: 'h0', value: p1 }] })
      }
      if (url === '/api/workspace/products/sync') {
        syncCalls++
        const body = JSON.parse(String(init?.body)) as { upserts: Array<{ info: { name: string } }> }
        uploadedNames.push(body.upserts[0]?.info.name ?? '')
        if (syncCalls === 1) {
          notifyFirstStarted()
          await syncGate
        }
        serverRev++
        return jsonResponse({ revision: serverRev, cacheTag: 'tag-' + serverRev, hashes: { [p1.id]: 'h' + serverRev } })
      }
      void firstSyncStarted
      void releaseFirstSync
      throw new Error('Unexpected: ' + url)
    })

    const loaded = (await client.readServerProducts(undefined, { parse: parseProject }))!
    const edit1 = client.writeServerProducts([{ ...loaded[0], info: { ...loaded[0].info, name: '第1次修改' } }])
    await firstStarted

    const queued: Promise<void>[] = []
    for (let i = 2; i <= 20; i++) {
      queued.push(client.writeServerProducts([{ ...loaded[0], info: { ...loaded[0].info, name: `第${i}次修改` } }]))
    }
    releaseFirst()
    await Promise.all([edit1, ...queued])

    expect(syncCalls).toBe(2)
    expect(uploadedNames).toEqual(['第1次修改', '第20次修改'])
  })

  it('运营数据按需加载营销大图，增量保存 QA 报告时不重传营销摘要', async () => {
    const p1 = createAnyProject('quiz')
    const baseOps = initialOps()
    const fullMkt: Marketing = {
      schemaVersion: 1, id: p1.id, name: '隐藏人格', subtitle: '', introduction: '简介', selling: '卖点',
      instructions: '', scenarios: '', notices: '', delivery: '', faq: '',
      cover: 'data:image/png;base64,FULLCOVER', preview: 'data:image/png;base64,FULLPREVIEW',
      copy: [], assets: [{ id: 'a1', name: '首图', data: 'data:image/png;base64,ASSET1', createdAt: new Date().toISOString() }],
    }
    const summaryMkt: Marketing = { ...fullMkt, cover: '', preview: '', assets: [] }
    const cache = createMemoryWorkspaceCache()
    const syncPayloads: unknown[] = []
    let detailsCalls = 0

    const client = createWorkspaceSyncClient(cache, async (input, init) => {
      const url = String(input)
      if (url === '/api/workspace/manifest') {
        return jsonResponse({
          records: { 'operations-v3': { revision: 4, cacheTag: 'ops-4' } },
          products: [],
        })
      }
      if (url === '/api/workspace/operations/bootstrap') {
        return jsonResponse({
          revision: 4,
          cacheTag: 'ops-4',
          core: {
            schemaVersion: 1, series: baseOps.series, tasks: baseOps.tasks,
            metadata: baseOps.metadata, reports: baseOps.reports, metrics: baseOps.metrics, inspirationRuns: baseOps.inspirationRuns,
          },
          releases: [],
          marketingManifest: { [p1.id]: { hash: 'mh-1', summary: summaryMkt } },
          versionManifest: [],
        })
      }
      if (url === '/api/workspace/operations/details') {
        detailsCalls++
        return jsonResponse({
          revision: 4,
          cacheTag: 'ops-4',
          marketing: [{ productId: p1.id, hash: 'mh-1', value: fullMkt }],
          versions: [],
        })
      }
      if (url === '/api/workspace/operations/sync') {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>
        syncPayloads.push(body)
        return jsonResponse({ revision: 5, cacheTag: 'ops-5', marketingHashes: {}, versionHashes: {}, releaseHashes: {} })
      }
      throw new Error('Unexpected: ' + url)
    })

    const bootOps = (await client.readServerOps())!
    expect(bootOps.marketing[p1.id].cover).toBe('')
    expect(bootOps.marketing[p1.id].assets).toHaveLength(0)

    const nextOps: Ops = {
      ...bootOps,
      reports: [{ schemaVersion: 1, id: 'r1', productId: p1.id, projectFingerprint: 'fp', createdAt: new Date().toISOString(), checks: [] }],
    }
    await client.writeServerOps(nextOps)
    expect(syncPayloads).toHaveLength(1)
    expect((syncPayloads[0] as Record<string, unknown>).marketingUpserts).toBeUndefined()
    expect((syncPayloads[0] as Record<string, unknown>).marketingDeletes).toBeUndefined()

    const hydrated = await client.hydrateServerProductOps(p1.id)
    expect(detailsCalls).toBe(1)
    expect(hydrated.marketing?.cover).toBe('data:image/png;base64,FULLCOVER')
    expect(hydrated.marketing?.assets).toHaveLength(1)

    const hydratedAgain = await client.hydrateServerProductOps(p1.id)
    expect(detailsCalls).toBe(1)
    expect(hydratedAgain.marketing).toBeUndefined()
  })
})
