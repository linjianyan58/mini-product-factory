import { useEffect, useRef, useState } from 'react'
import type { ProductSummary, Project } from '../core/project'
import { fullCheck, fingerprint } from './quality-lab'
import type { Ops } from './model'

export const phases = { draft:'草稿', producing:'生产中', pending:'待检查', checked:'检查通过', published:'已发布', archived:'已归档' } as const
export type Phase = keyof typeof phases

export function useProductStates(products: Project[], ops: Ops, catalog?: ProductSummary[]) {
  const cacheRef = useRef<Map<string, string>>(new Map())
  const [hashes, setHashes] = useState<Map<string, { updatedAt: string; signature: string }>>(() => new Map())

  useEffect(() => {
    let active = true
    Promise.all(products.map(async project => {
      const cacheKey = `${project.id}:${project.updatedAt}`
      const hit = cacheRef.current.get(cacheKey)
      if (hit !== undefined) return [project.id, { updatedAt: project.updatedAt, signature: hit }] as const
      try {
        const signature = await fingerprint(project)
        cacheRef.current.set(cacheKey, signature)
        return [project.id, { updatedAt: project.updatedAt, signature }] as const
      } catch {
        return [project.id, { updatedAt: project.updatedAt, signature: '' }] as const
      }
    })).then(entries => {
      if (active) setHashes(new Map(entries))
    })
    return () => { active = false }
  }, [products])

  const items: ProductSummary[] = products.length ? products : (catalog ?? [])
  const fullById = new Map(products.map(item => [item.id, item]))

  return new Map(items.map((item): [string, Phase] => {
    const meta = ops.metadata[item.id]
    if (meta?.archived) return [item.id, 'archived']

    const full = fullById.get(item.id)
    const hashEntry = hashes.get(item.id)
    const signature = full && hashEntry?.updatedAt === full.updatedAt ? hashEntry.signature : undefined

    const allReports = ops.reports.filter(entry => entry.productId === item.id)
    const matchedReports = signature !== undefined
      ? allReports.filter(entry => entry.projectFingerprint === signature)
      : allReports.filter(entry => entry.createdAt >= item.updatedAt)

    const report = matchedReports.at(-1)
    const reportIds = new Set(matchedReports.filter(fullCheck).map(entry => entry.id))
    const released = ops.releases.some(
      entry =>
        entry.productId === item.id &&
        reportIds.has(entry.reportId) &&
        (signature !== undefined || entry.createdAt >= item.updatedAt),
    )

    const phase: Phase = released ? 'published' : report && fullCheck(report) ? 'checked' :
      meta?.phase === 'producing' ? 'producing' :
      meta?.phase === 'pending' || full?.status === 'exported' || allReports.length > 0 ? 'pending' : 'draft'
    return [item.id, phase]
  }))
}
