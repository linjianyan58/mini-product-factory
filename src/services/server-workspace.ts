import { isEngineId } from '../core/engines/registry'
import type { ProductSummary, Project } from '../core/project'
import type { Marketing, Ops, Release, Snapshot } from '../operations/model'
import { workspaceCache, type CachedProductEntry, type WorkspaceCache } from './workspace-cache'

export const hostedStorage = typeof document !== 'undefined' &&
  document.querySelector('meta[name="mpf-storage"]')?.getAttribute('content') === 'server'
export const workspaceReadyOnLoad = hostedStorage &&
  document.querySelector('meta[name="mpf-workspace-ready"]')?.getAttribute('content') === 'yes'

export type ManifestProduct = ProductSummary & { hash: string }
export type WorkspaceManifest = {
  records: Record<string, { revision: number; cacheTag: string }>
  products: ManifestProduct[]
}

export type OpsCore = Pick<Ops, 'schemaVersion' | 'series' | 'tasks' | 'metadata' | 'reports' | 'metrics' | 'inspirationRuns'>
export type OperationsBootstrap = {
  revision: number
  cacheTag: string
  core: OpsCore
  releases: Release[]
  marketingManifest: Record<string, { hash: string; summary: Marketing }>
  versionManifest: Array<{ id: string; productId: string; hash: string; meta: Omit<Snapshot, 'snapshot'> }>
}

const batchChunkSize = 4
const manifestBurstMs = 500

function marketingSummaryOf(pack: Marketing): Marketing {
  return { ...pack, cover: '', preview: '', assets: [] }
}

function opsCoreOf(ops: Ops): OpsCore {
  return {
    schemaVersion: ops.schemaVersion,
    series: ops.series,
    tasks: ops.tasks,
    metadata: ops.metadata,
    reports: ops.reports,
    metrics: ops.metrics,
    inspirationRuns: ops.inspirationRuns,
  }
}

function raceAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise
  if (signal.aborted) return Promise.reject(signal.reason ?? new DOMException('Aborted', 'AbortError'))
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason ?? new DOMException('Aborted', 'AbortError'))
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(
      value => { signal.removeEventListener('abort', onAbort); resolve(value) },
      error => { signal.removeEventListener('abort', onAbort); reject(error) },
    )
  })
}

function sameOrder(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((id, index) => id === b[index])
}

/** Creates an incremental workspace sync client backed by a pluggable cache and fetch transport. */
export function createWorkspaceSyncClient(
  cache: WorkspaceCache = workspaceCache,
  transport: typeof fetch = (...args) => fetch(...args),
) {
  const versions = new Map<string, number>()
  const pending = new Map<string, Promise<void>>()
  const syncedProducts = new Map<string, { ref: Project; hash: string }>()
  let syncedOrder: string[] = []
  let sharedManifest: { promise: Promise<WorkspaceManifest>; expiresAt: number } | undefined

  type ProductWaiter = { resolve: () => void; reject: (error: unknown) => void }
  let queuedProducts: { list: Project[]; waiters: ProductWaiter[] } | undefined
  let productFlushing = false

  let syncedCoreJson = ''
  let opsManifest: {
    marketing: Record<string, { hash: string; summary: Marketing }>
    versions: Array<{ id: string; productId: string; hash: string; meta: Omit<Snapshot, 'snapshot'> }>
  } = { marketing: {}, versions: [] }
  const hydratedMarketingIds = new Set<string>()
  const hydratedVersionIds = new Set<string>()
  const syncedMarketingRefs = new Map<string, Marketing>()
  const syncedVersionRefs = new Map<string, Snapshot>()
  const syncedReleaseIds = new Set<string>()

  function invalidateManifest() {
    sharedManifest = undefined
  }

  async function clearCache() {
    invalidateManifest()
    versions.clear()
    syncedProducts.clear()
    syncedOrder = []
    syncedCoreJson = ''
    opsManifest = { marketing: {}, versions: [] }
    hydratedMarketingIds.clear()
    hydratedVersionIds.clear()
    syncedMarketingRefs.clear()
    syncedVersionRefs.clear()
    syncedReleaseIds.clear()
    await cache.clear().catch(() => {})
  }

  function handleUnauthorized(status: number) {
    if (status === 401) void clearCache()
  }

  async function workspaceRequest<T>(path: string, body?: unknown, method: 'GET' | 'PUT' | 'POST' = body !== undefined ? 'PUT' : 'GET'): Promise<T> {
    const timeoutMs = (path === '' || path.startsWith('?')) ? 180_000 : 60_000
    const response = await transport('/api/workspace' + path, {
      method,
      ...(body !== undefined && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
      cache: 'no-store',
      credentials: 'same-origin',
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    })
    handleUnauthorized(response.status)
    const result = await response.json().catch(() => ({}))
    if (!response.ok) {
      const message = typeof result.error === 'string' ? result.error : '无法连接工作区存储服务器。'
      if (response.status === 409 && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('workspace-conflict', { detail: message }))
      }
      throw new Error(message)
    }
    return result as T
  }

  async function loadManifest(signal?: AbortSignal, force = false): Promise<WorkspaceManifest> {
    if (force) invalidateManifest()
    const now = Date.now()
    if (sharedManifest && sharedManifest.expiresAt > now) {
      return raceAbort(sharedManifest.promise, signal)
    }
    const deadline = AbortSignal.timeout(15_000)
    const entry = { promise: null as unknown as Promise<WorkspaceManifest>, expiresAt: now + manifestBurstMs }
    const requestPromise = (async () => {
      const response = await transport('/api/workspace/manifest', {
        cache: 'no-store',
        credentials: 'same-origin',
        redirect: 'error',
        signal: deadline,
      })
      handleUnauthorized(response.status)
      if (!response.ok) throw new Error('无法读取服务器工作区清单。')
      const data = await response.json() as WorkspaceManifest
      if (sharedManifest === entry) {
        entry.expiresAt = Date.now() + manifestBurstMs
      }
      return data
    })().catch(error => {
      if (sharedManifest === entry) invalidateManifest()
      throw error
    })
    entry.promise = requestPromise
    sharedManifest = entry
    return raceAbort(requestPromise, signal)
  }

  async function readServerRecord(key: string, signal?: AbortSignal, options?: { force?: boolean }): Promise<unknown> {
    const manifest = await loadManifest(signal, options?.force)
    const meta = manifest.records[key]
    if (!meta) {
      versions.set(key, 0)
      await cache.deleteRecord(key)
      return undefined
    }

    const cached = await cache.getRecord(key)
    if (cached && cached.cacheTag === meta.cacheTag && cached.revision === meta.revision) {
      versions.set(key, meta.revision)
      return cached.value
    }

    const timeout = (key === 'products' || key === 'operations-v3') ? 90_000 : 45_000
    const deadline = AbortSignal.timeout(timeout)
    const combinedSignal = signal ? AbortSignal.any([signal, deadline]) : deadline
    const response = await transport('/api/workspace/record?key=' + encodeURIComponent(key), {
      cache: 'no-cache',
      credentials: 'same-origin',
      redirect: 'error',
      signal: combinedSignal,
    })
    handleUnauthorized(response.status)
    if (!response.ok) throw new Error('无法读取服务器工作区。')
    const headerTag = response.headers.get('X-Workspace-Cache-Tag')
    const result = await response.json() as { revision: number; value?: unknown }
    versions.set(key, result.revision)
    const tagToStore = headerTag || (result.revision === meta.revision ? meta.cacheTag : '')
    if (result.value !== undefined && tagToStore) {
      await cache.putRecord({ key, revision: result.revision, cacheTag: tagToStore, value: result.value })
    }
    return result.value
  }

  async function fetchBatchChunk(ids: string[], signal?: AbortSignal): Promise<{ revision: number; cacheTag: string; items: CachedProductEntry[] }> {
    const deadline = AbortSignal.timeout(90_000)
    const combinedSignal = signal ? AbortSignal.any([signal, deadline]) : deadline
    const response = await transport('/api/workspace/products/batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids }),
      cache: 'no-store',
      credentials: 'same-origin',
      redirect: 'error',
      signal: combinedSignal,
    })
    handleUnauthorized(response.status)
    if (!response.ok) throw new Error('无法读取服务器产品详情。')
    return response.json() as Promise<{ revision: number; cacheTag: string; items: CachedProductEntry[] }>
  }

  async function readServerProducts<T = unknown>(
    signal?: AbortSignal,
    options?: { force?: boolean; parse?: (raw: unknown) => T; attempt?: number },
  ): Promise<T[] | undefined> {
    const attempt = options?.attempt ?? 0
    const manifest = await loadManifest(signal, options?.force || attempt > 0)
    const meta = manifest.records.products
    if (!meta) {
      versions.set('products', 0)
      syncedProducts.clear()
      syncedOrder = []
      await cache.clearProducts()
      return undefined
    }

    const cachedEntries = await cache.getAllProducts()
    const cachedMap = new Map(cachedEntries.map(entry => [entry.id, entry]))
    const cachedMeta = await cache.getProductsMeta()
    const manifestIds = new Set(manifest.products.map(item => item.id))

    const parsedById = new Map<string, { item: T; hash: string }>()
    const missingIds: string[] = []
    for (const entry of manifest.products) {
      const hit = cachedMap.get(entry.id)
      if (hit && hit.hash === entry.hash) {
        try {
          const item = options?.parse ? options.parse(hit.value) : (hit.value as T)
          parsedById.set(entry.id, { item, hash: entry.hash })
          continue
        } catch {
          // Re-fetch if cached entry fails schema validation.
        }
      }
      missingIds.push(entry.id)
    }

    const staleIds = cachedEntries.filter(entry => !manifestIds.has(entry.id)).map(entry => entry.id)
    const upsertsToCache: CachedProductEntry[] = []
    let finalRevision = meta.revision
    let finalCacheTag = meta.cacheTag

    for (let offset = 0; offset < missingIds.length; offset += batchChunkSize) {
      const slice = missingIds.slice(offset, offset + batchChunkSize)
      const batch = await fetchBatchChunk(slice, signal)
      if (batch.revision !== meta.revision) {
        if (attempt < 1) {
          return readServerProducts(signal, { ...options, force: true, attempt: attempt + 1 })
        }
        finalRevision = batch.revision
        finalCacheTag = batch.cacheTag
      }
      for (const fetched of batch.items) {
        const item = options?.parse ? options.parse(fetched.value) : (fetched.value as T)
        parsedById.set(fetched.id, { item, hash: fetched.hash })
        upsertsToCache.push(fetched)
      }
    }

    const order = manifest.products.map(item => item.id)
    const metaChanged = !cachedMeta ||
      cachedMeta.productsRevision !== finalRevision ||
      cachedMeta.productsCacheTag !== finalCacheTag ||
      !sameOrder(cachedMeta.productOrder, order)

    if (upsertsToCache.length > 0 || staleIds.length > 0 || metaChanged) {
      await cache.applyProductChanges(upsertsToCache, staleIds, {
        name: 'products',
        productsRevision: finalRevision,
        productsCacheTag: finalCacheTag,
        productOrder: order,
      })
    }

    versions.set('products', finalRevision)
    syncedProducts.clear()
    const result: T[] = []
    for (const id of order) {
      const resolved = parsedById.get(id)
      if (!resolved) continue
      result.push(resolved.item)
      syncedProducts.set(id, { ref: resolved.item as unknown as Project, hash: resolved.hash })
    }
    syncedOrder = order
    return result
  }

  async function runProductSync(products: Project[]): Promise<void> {
    const revision = versions.get('products')
    if (revision === undefined) throw new Error('请先读取服务器工作区。')

    const upserts: Project[] = []
    const nextIds = products.map(item => item.id)
    const nextIdSet = new Set(nextIds)

    for (const item of products) {
      const previous = syncedProducts.get(item.id)
      if (!previous || previous.ref !== item) {
        upserts.push(item)
      }
    }
    const deletes: string[] = []
    for (const id of syncedProducts.keys()) {
      if (!nextIdSet.has(id)) deletes.push(id)
    }

    if (!upserts.length && !deletes.length && sameOrder(syncedOrder, nextIds)) return

    const response = await workspaceRequest<{ revision: number; cacheTag: string; hashes: Record<string, string> }>(
      '/products/sync',
      { revision, upserts, deletes, order: nextIds },
      'POST',
    )

    invalidateManifest()
    versions.set('products', response.revision)

    const cacheUpserts: CachedProductEntry[] = upserts.map(item => ({
      id: item.id,
      hash: response.hashes[item.id] ?? '',
      value: item,
    }))
    const validUpserts = cacheUpserts.filter(entry => Boolean(entry.hash))

    for (const id of deletes) syncedProducts.delete(id)
    for (const item of upserts) {
      const hash = response.hashes[item.id]
      if (hash) syncedProducts.set(item.id, { ref: item, hash })
    }
    syncedOrder = nextIds

    await cache.applyProductChanges(validUpserts, deletes, {
      name: 'products',
      productsRevision: response.revision,
      productsCacheTag: response.cacheTag,
      productOrder: nextIds,
    })
  }

  async function flushProductQueue() {
    if (productFlushing) return
    productFlushing = true
    try {
      while (queuedProducts) {
        const batch = queuedProducts
        queuedProducts = undefined
        try {
          await runProductSync(batch.list)
          for (const waiter of batch.waiters) waiter.resolve()
        } catch (error) {
          for (const waiter of batch.waiters) waiter.reject(error)
        }
      }
    } finally {
      productFlushing = false
    }
  }

  function writeServerProducts(products: Project[]): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      if (queuedProducts) {
        queuedProducts.list = products
        queuedProducts.waiters.push({ resolve, reject })
      } else {
        queuedProducts = { list: products, waiters: [{ resolve, reject }] }
      }
      queueMicrotask(() => { void flushProductQueue() })
    })
  }

  async function readServerOps(
    signal?: AbortSignal,
    options?: { force?: boolean; parse?: (raw: unknown) => Ops },
  ): Promise<Ops | undefined> {
    const manifest = await loadManifest(signal, options?.force)
    const meta = manifest.records['operations-v3']
    if (!meta) {
      versions.set('operations-v3', 0)
      syncedCoreJson = ''
      opsManifest = { marketing: {}, versions: [] }
      hydratedMarketingIds.clear()
      hydratedVersionIds.clear()
      syncedMarketingRefs.clear()
      syncedVersionRefs.clear()
      syncedReleaseIds.clear()
      await cache.deleteRecord('ops-v3-bootstrap')
      return undefined
    }

    const cached = await cache.getRecord('ops-v3-bootstrap')
    let bootstrap: OperationsBootstrap
    if (cached && cached.cacheTag === meta.cacheTag && cached.revision === meta.revision) {
      bootstrap = cached.value as OperationsBootstrap
    } else {
      const deadline = AbortSignal.timeout(45_000)
      const combinedSignal = signal ? AbortSignal.any([signal, deadline]) : deadline
      const response = await transport('/api/workspace/operations/bootstrap', {
        cache: 'no-cache',
        credentials: 'same-origin',
        redirect: 'error',
        signal: combinedSignal,
      })
      handleUnauthorized(response.status)
      if (!response.ok) throw new Error('无法读取服务器运营数据。')
      bootstrap = await response.json() as OperationsBootstrap
      await cache.putRecord({
        key: 'ops-v3-bootstrap',
        revision: bootstrap.revision,
        cacheTag: bootstrap.cacheTag,
        value: bootstrap,
      })
    }

    hydratedMarketingIds.clear()
    hydratedVersionIds.clear()
    syncedMarketingRefs.clear()
    syncedVersionRefs.clear()
    syncedReleaseIds.clear()

    const marketingRecord: Record<string, Marketing> = {}
    for (const [pid, entry] of Object.entries(bootstrap.marketingManifest)) {
      const cMkt = await cache.getRecord('ops-mkt:' + pid)
      if (cMkt && cMkt.cacheTag === entry.hash) {
        marketingRecord[pid] = cMkt.value as Marketing
        hydratedMarketingIds.add(pid)
      } else {
        marketingRecord[pid] = entry.summary
      }
    }

    const hydratedVersions: Snapshot[] = []
    for (const vEntry of bootstrap.versionManifest) {
      const cVer = await cache.getRecord('ops-ver:' + vEntry.id)
      if (cVer && cVer.cacheTag === vEntry.hash) {
        hydratedVersions.push(cVer.value as Snapshot)
        hydratedVersionIds.add(vEntry.id)
      }
    }

    const rawOps: Ops = {
      ...bootstrap.core,
      marketing: marketingRecord,
      versions: hydratedVersions,
      releases: bootstrap.releases,
    }
    const finalOps = options?.parse ? options.parse(rawOps) : rawOps

    opsManifest = {
      marketing: { ...bootstrap.marketingManifest },
      versions: [...bootstrap.versionManifest],
    }
    syncedCoreJson = JSON.stringify(opsCoreOf(finalOps))
    for (const [pid, pack] of Object.entries(finalOps.marketing)) {
      syncedMarketingRefs.set(pid, pack)
    }
    for (const v of finalOps.versions) {
      syncedVersionRefs.set(v.id, v)
    }
    for (const r of finalOps.releases) {
      syncedReleaseIds.add(r.id)
    }
    versions.set('operations-v3', bootstrap.revision)
    return finalOps
  }

  async function hydrateServerProductOps(
    productId: string,
    options?: { parseMarketing?: (raw: unknown) => Marketing; parseVersion?: (raw: unknown) => Snapshot },
  ): Promise<{ marketing?: Marketing; versions: Snapshot[] }> {
    const mktMeta = opsManifest.marketing[productId]
    const verEntries = opsManifest.versions.filter(v => v.productId === productId)
    let resolvedMkt: Marketing | undefined
    const resolvedVersions: Snapshot[] = []

    const missingMktIds: string[] = []
    if (mktMeta && !hydratedMarketingIds.has(productId)) {
      const cachedMkt = await cache.getRecord('ops-mkt:' + productId)
      if (cachedMkt && cachedMkt.cacheTag === mktMeta.hash) {
        const parsed = options?.parseMarketing ? options.parseMarketing(cachedMkt.value) : (cachedMkt.value as Marketing)
        hydratedMarketingIds.add(productId)
        syncedMarketingRefs.set(productId, parsed)
        resolvedMkt = parsed
      } else {
        missingMktIds.push(productId)
      }
    }

    const missingVerIds: string[] = []
    for (const entry of verEntries) {
      if (hydratedVersionIds.has(entry.id)) continue
      const cachedVer = await cache.getRecord('ops-ver:' + entry.id)
      if (cachedVer && cachedVer.cacheTag === entry.hash) {
        const parsed = options?.parseVersion ? options.parseVersion(cachedVer.value) : (cachedVer.value as Snapshot)
        hydratedVersionIds.add(entry.id)
        syncedVersionRefs.set(entry.id, parsed)
        resolvedVersions.push(parsed)
      } else {
        missingVerIds.push(entry.id)
      }
    }

    if (missingMktIds.length || missingVerIds.length) {
      const details = await workspaceRequest<{
        revision: number
        cacheTag: string
        marketing: Array<{ productId: string; hash: string; value: unknown }>
        versions: Array<{ id: string; hash: string; value: unknown }>
      }>('/operations/details', { marketingIds: missingMktIds, versionIds: missingVerIds }, 'POST')

      for (const item of details.marketing) {
        const parsed = options?.parseMarketing ? options.parseMarketing(item.value) : (item.value as Marketing)
        hydratedMarketingIds.add(item.productId)
        syncedMarketingRefs.set(item.productId, parsed)
        resolvedMkt = parsed
        await cache.putRecord({
          key: 'ops-mkt:' + item.productId,
          revision: details.revision,
          cacheTag: item.hash,
          value: item.value,
        })
      }
      for (const item of details.versions) {
        const parsed = options?.parseVersion ? options.parseVersion(item.value) : (item.value as Snapshot)
        hydratedVersionIds.add(item.id)
        syncedVersionRefs.set(item.id, parsed)
        resolvedVersions.push(parsed)
        await cache.putRecord({
          key: 'ops-ver:' + item.id,
          revision: details.revision,
          cacheTag: item.hash,
          value: item.value,
        })
      }
    }

    return { marketing: resolvedMkt, versions: resolvedVersions }
  }

  function writeServerOps(nextOps: Ops): Promise<void> {
    const next = (pending.get('operations-v3') ?? Promise.resolve()).then(async () => {
      const revision = versions.get('operations-v3')
      if (revision === undefined) throw new Error('请先读取服务器运营数据。')

      const core = opsCoreOf(nextOps)
      const nextCoreJson = JSON.stringify(core)
      const sendCore = nextCoreJson !== syncedCoreJson

      const marketingUpserts: Record<string, Marketing> = {}
      for (const [pid, pack] of Object.entries(nextOps.marketing)) {
        if (syncedMarketingRefs.get(pid) !== pack) {
          marketingUpserts[pid] = pack
        }
      }
      const marketingDeletes: string[] = []
      for (const pid of hydratedMarketingIds) {
        if (!Object.hasOwn(nextOps.marketing, pid)) marketingDeletes.push(pid)
      }

      const versionUpserts: Snapshot[] = []
      const nextVersionIds = new Set<string>()
      for (const v of nextOps.versions) {
        nextVersionIds.add(v.id)
        if (syncedVersionRefs.get(v.id) !== v) {
          versionUpserts.push(v)
        }
      }
      const versionDeletes: string[] = []
      for (const id of hydratedVersionIds) {
        if (!nextVersionIds.has(id)) versionDeletes.push(id)
      }

      const releaseUpserts: Release[] = []
      const nextReleaseIds = new Set<string>()
      for (const r of nextOps.releases) {
        nextReleaseIds.add(r.id)
        if (!syncedReleaseIds.has(r.id)) {
          releaseUpserts.push(r)
        }
      }
      const releaseDeletes: string[] = []
      for (const id of syncedReleaseIds) {
        if (!nextReleaseIds.has(id)) releaseDeletes.push(id)
      }

      if (!sendCore &&
        !Object.keys(marketingUpserts).length && !marketingDeletes.length &&
        !versionUpserts.length && !versionDeletes.length &&
        !releaseUpserts.length && !releaseDeletes.length) {
        return
      }

      const response = await workspaceRequest<{
        revision: number
        cacheTag: string
        marketingHashes: Record<string, string>
        versionHashes: Record<string, string>
        releaseHashes: Record<string, string>
      }>('/operations/sync', {
        revision,
        ...(sendCore ? { core } : {}),
        ...(Object.keys(marketingUpserts).length ? { marketingUpserts } : {}),
        ...(marketingDeletes.length ? { marketingDeletes } : {}),
        ...(versionUpserts.length ? { versionUpserts } : {}),
        ...(versionDeletes.length ? { versionDeletes } : {}),
        ...(releaseUpserts.length ? { releaseUpserts } : {}),
        ...(releaseDeletes.length ? { releaseDeletes } : {}),
      }, 'POST')

      invalidateManifest()
      versions.set('operations-v3', response.revision)
      syncedCoreJson = nextCoreJson

      for (const pid of marketingDeletes) {
        hydratedMarketingIds.delete(pid)
        syncedMarketingRefs.delete(pid)
        delete opsManifest.marketing[pid]
        await cache.deleteRecord('ops-mkt:' + pid)
      }
      for (const [pid, pack] of Object.entries(marketingUpserts)) {
        const hash = response.marketingHashes[pid]
        hydratedMarketingIds.add(pid)
        syncedMarketingRefs.set(pid, pack)
        if (hash) {
          opsManifest.marketing[pid] = { hash, summary: marketingSummaryOf(pack) }
          await cache.putRecord({ key: 'ops-mkt:' + pid, revision: response.revision, cacheTag: hash, value: pack })
        }
      }

      for (const id of versionDeletes) {
        hydratedVersionIds.delete(id)
        syncedVersionRefs.delete(id)
        opsManifest.versions = opsManifest.versions.filter(entry => entry.id !== id)
        await cache.deleteRecord('ops-ver:' + id)
      }
      for (const v of versionUpserts) {
        const hash = response.versionHashes[v.id]
        hydratedVersionIds.add(v.id)
        syncedVersionRefs.set(v.id, v)
        if (hash) {
          const entry = {
            id: v.id,
            productId: v.productId,
            hash,
            meta: { schemaVersion: 1 as const, id: v.id, productId: v.productId, name: v.name, notes: v.notes, createdAt: v.createdAt },
          }
          const idx = opsManifest.versions.findIndex(item => item.id === v.id)
          if (idx >= 0) opsManifest.versions[idx] = entry
          else opsManifest.versions.push(entry)
          await cache.putRecord({ key: 'ops-ver:' + v.id, revision: response.revision, cacheTag: hash, value: v })
        }
      }

      for (const id of releaseDeletes) syncedReleaseIds.delete(id)
      for (const r of releaseUpserts) syncedReleaseIds.add(r.id)

      const lightReleases = nextOps.releases.map(r => ({ ...r, html: '', archive: undefined }))
      await cache.putRecord({
        key: 'ops-v3-bootstrap',
        revision: response.revision,
        cacheTag: response.cacheTag,
        value: {
          revision: response.revision,
          cacheTag: response.cacheTag,
          core,
          releases: lightReleases,
          marketingManifest: opsManifest.marketing,
          versionManifest: opsManifest.versions,
        } satisfies OperationsBootstrap,
      })
    })
    const settled = next.catch(() => {})
    pending.set('operations-v3', settled)
    void settled.then(() => { if (pending.get('operations-v3') === settled) pending.delete('operations-v3') })
    return next
  }

  function readServerReleasePayload(id: string) {
    return workspaceRequest<{ id: string; html: string; archive?: string }>('/operations/release?id=' + encodeURIComponent(id))
  }

  function writeServerRecord(key: string, value: unknown): Promise<void> {
    const next = (pending.get(key) ?? Promise.resolve()).then(async () => {
      const revision = versions.get(key)
      if (revision === undefined) throw new Error('请先读取服务器工作区。')
      const result = await workspaceRequest<{ revisions: Record<string, number>; cacheTags?: Record<string, string> }>(
        '/record?key=' + encodeURIComponent(key),
        { revision, value },
      )
      invalidateManifest()
      const nextRevision = result.revisions[key]
      versions.set(key, nextRevision)
      const cacheTag = result.cacheTags?.[key]
      if (cacheTag) await cache.putRecord({ key, revision: nextRevision, cacheTag, value })
      else await cache.deleteRecord(key)
    })
    const settled = next.catch(() => {})
    pending.set(key, settled)
    void settled.then(() => { if (pending.get(key) === settled) pending.delete(key) })
    return next
  }

  async function readProductCatalog(signal?: AbortSignal, force = false): Promise<ProductSummary[]> {
    const manifest = await loadManifest(signal, force)
    return [...manifest.products]
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .filter((item): item is ManifestProduct => Boolean(item && typeof item.id === 'string' && isEngineId(item.engineId) &&
        typeof item.updatedAt === 'string' && typeof item.info?.name === 'string'))
      .map(({ id, engineId, updatedAt, info }) => ({ id, engineId, updatedAt, info: { name: info.name } }))
  }

  return {
    workspaceRequest,
    loadManifest,
    readServerRecord,
    readServerProducts,
    writeServerRecord,
    writeServerProducts,
    readServerOps,
    hydrateServerProductOps,
    writeServerOps,
    readServerReleasePayload,
    readProductCatalog,
    clearCache,
  }
}

const defaultClient = createWorkspaceSyncClient()

export const workspaceRequest = defaultClient.workspaceRequest
export const readServerRecord = defaultClient.readServerRecord
export const readServerProducts = defaultClient.readServerProducts
export const writeServerRecord = defaultClient.writeServerRecord
export const writeServerProducts = defaultClient.writeServerProducts
export const readServerOps = defaultClient.readServerOps
export const hydrateServerProductOps = defaultClient.hydrateServerProductOps
export const writeServerOps = defaultClient.writeServerOps
export const readServerReleasePayload = defaultClient.readServerReleasePayload
export const readProductCatalog = defaultClient.readProductCatalog
export const clearWorkspaceCache = defaultClient.clearCache

export const workspaceStatus = () => workspaceRequest<{ authenticated: boolean; setupRequired: boolean; empty: boolean; recovery: boolean }>('/status')

export async function workspaceLogin(password: string) {
  const response = await fetch('/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({ username: 'admin', password }),
  })
  if (!response.ok) {
    const result = await response.json().catch(() => ({}))
    throw new Error(typeof result.error === 'string' ? result.error : '无法登录，请重试。')
  }
}

export async function workspaceLogout() {
  await clearWorkspaceCache()
  const response = await fetch('/api/logout', { method: 'POST', credentials: 'same-origin' })
  if (!response.ok) throw new Error('退出登录失败，请重试。')
  window.location.reload()
}

export async function changeWorkspacePassword(currentPassword: string, newPassword: string) {
  const response = await fetch('/api/password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    redirect: 'error',
    body: JSON.stringify({ currentPassword, newPassword }),
  })
  if (!response.ok) {
    const result = await response.json().catch(() => ({}))
    throw new Error(typeof result.error === 'string' ? result.error : '无法修改密码，请重试。')
  }
}
