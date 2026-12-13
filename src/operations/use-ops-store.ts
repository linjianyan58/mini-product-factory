import { useEffect, useRef, useState } from 'react'
import { hydrateServerProductOps, hostedStorage, readServerOps, writeServerOps } from '../services/server-workspace'
import { readRecord, writeRecord } from '../services/storage'
import { initialOps, marketingSchema, versionSchema, type Ops } from './model'
import { parseStoredOps } from './production'
import type { OpsStore } from './workspace'

function leanOps(ops: Ops): Ops {
  if (!ops.releases.some(r => r.html || r.archive)) return ops
  return {
    ...ops,
    releases: ops.releases.map(r => (r.html || r.archive ? { ...r, html: '', archive: undefined } : r)),
  }
}

export function useOpsStore(): OpsStore {
  const [value, setValue] = useState<Ops>(initialOps)
  const current = useRef<Ops>(value)
  const revision = useRef(0)
  const queue = useRef(Promise.resolve())
  const loadPromise = useRef<Promise<boolean>>(Promise.resolve(false))
  const loadStatus = useRef<'loading' | 'saved' | 'unavailable'>('loading')
  const [status, setStatus] = useState<OpsStore['status']>('loading')
  const [lastError, setLastError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [hydratingProducts, setHydratingProducts] = useState<Set<string>>(() => new Set())
  const inflightHydrations = useRef(new Map<string, Promise<void>>())

  useEffect(() => {
    const request = new AbortController()
    loadStatus.current = 'loading'
    setStatus('loading')
    const loader = hostedStorage
      ? readServerOps(request.signal, { force: attempt > 0, parse: parseStoredOps })
      : readRecord('operations-v3', request.signal, attempt > 0).then(raw => parseStoredOps(raw))

    const tracked = loader.then(loaded => {
      if (request.signal.aborted) return false
      if (loaded !== undefined) {
        current.current = loaded
        setValue(loaded)
      }
      loadStatus.current = 'saved'
      setLastError('')
      setStatus('saved')
      return true
    }).catch(error => {
      if (request.signal.aborted) return false
      loadStatus.current = 'unavailable'
      setLastError(error instanceof Error ? error.message : '无法读取服务器运营数据。')
      setStatus('unavailable')
      return false
    })

    loadPromise.current = tracked
    return () => request.abort()
  }, [attempt])

  function retry() {
    setLastError('')
    setAttempt(count => count + 1)
  }

  function update(transform: (previous: Ops) => Ops): Promise<boolean> {
    if (loadStatus.current === 'unavailable') {
      setLastError('运营数据尚未完成读取，请点击顶部“重试读取”后再操作。')
      return Promise.resolve(false)
    }
    setLastError('')
    setStatus('saving')
    const token = ++revision.current
    const pending = queue.current.then(async () => {
      if (loadStatus.current === 'loading') {
        const loaded = await loadPromise.current
        if (!loaded) {
          setLastError(prev => prev || '运营数据尚未完成读取，请点击顶部“重试读取”后再操作。')
          if (token === revision.current) setStatus('unavailable')
          return false
        }
      }
      try {
        const next = transform(current.current)
        if (hostedStorage) {
          await writeServerOps(next)
          const stored = leanOps(next)
          current.current = stored
          setValue(stored)
        } else {
          await writeRecord('operations-v3', next)
          current.current = next
          setValue(next)
        }
        setLastError('')
        if (token === revision.current) setStatus('saved')
        return true
      } catch (error) {
        const message = error instanceof Error ? error.message : '保存失败。请检查服务器连接，重试后再继续。'
        setLastError(message)
        if (token === revision.current) setStatus('failed')
        return false
      }
    })
    queue.current = pending.then(() => {})
    return pending
  }

  async function ensureProduct(productId: string): Promise<void> {
    if (!hostedStorage || !productId) return
    if (loadStatus.current === 'loading') await loadPromise.current
    if (loadStatus.current !== 'saved') return
    const existingTask = inflightHydrations.current.get(productId)
    if (existingTask) return existingTask

    const task = (async () => {
      setHydratingProducts(prev => new Set([...prev, productId]))
      try {
        const hydrated = await hydrateServerProductOps(productId, {
          parseMarketing: raw => marketingSchema.parse(raw),
          parseVersion: raw => versionSchema.parse(raw),
        })
        const prev = current.current
        let changed = false
        let nextMarketing = prev.marketing
        if (hydrated.marketing) {
          const existing = prev.marketing[productId]
          const isStub = !existing || (!existing.cover && !existing.preview && existing.assets.length === 0)
          if (isStub) {
            nextMarketing = { ...prev.marketing, [productId]: hydrated.marketing }
            changed = true
          }
        }
        let nextVersions = prev.versions
        if (hydrated.versions.length) {
          const existingIds = new Set(prev.versions.map(v => v.id))
          const additions = hydrated.versions.filter(v => !existingIds.has(v.id))
          if (additions.length) {
            nextVersions = [...prev.versions, ...additions]
            changed = true
          }
        }
        if (changed) {
          const merged = { ...prev, marketing: nextMarketing, versions: nextVersions }
          current.current = merged
          setValue(merged)
        }
      } finally {
        inflightHydrations.current.delete(productId)
        setHydratingProducts(prev => {
          const next = new Set(prev)
          next.delete(productId)
          return next
        })
      }
    })()

    inflightHydrations.current.set(productId, task)
    return task
  }

  return {
    value,
    status,
    lastError,
    update,
    read: () => current.current,
    ...(hostedStorage ? { ensureProduct, hydratingProducts } : {}),
    retry,
  }
}
