import { useEffect, useMemo, useRef, useState } from 'react'
import { Images, Sparkles } from 'lucide-react'
import {
  fillImageSlot, imagePrompt, missingImageSlots, recommendImagePlan, slotOrientation, slotSnippet,
  type ImagePlanResult, type ImageSlot, type ImageSlotDecision,
} from '../core/image-slots'
import type { Project, ProjectEdit } from '../core/project'
import { modelConfigured, type ApiSettings } from '../services/completion'
import { ImageRequestError, prepareGeneratedImage, requestCover } from '../services/image-generation'
import { requestImagePlan } from '../services/image-planning'
import type { ImageModel } from './cover-tools'
import { formatElapsed, useElapsedSeconds } from './generation-progress'
import { ModelSettings } from './model-settings'

type Failure = { key: string; label: string; message: string }
type Batch = {
  total: number; processed: number; filled: number; skipped: number; failed: number
  current?: string; status: 'running' | 'done' | 'stopped' | 'paused'
}

type GroupId = 'brand' | 'question' | 'option' | 'result' | 'story'
const groupMeta: { id: GroupId; title: string }[] = [
  { id: 'brand', title: '封面与背景' },
  { id: 'question', title: '题目配图' },
  { id: 'option', title: '选项配图' },
  { id: 'result', title: '结果封面' },
  { id: 'story', title: '剧情与结局配图' },
]

function groupOf(kind: ImageSlot['kind']): GroupId {
  if (kind === 'cover' || kind === 'background' || kind === 'mobile-background') return 'brand'
  if (kind === 'question' || kind === 'option' || kind === 'result') return kind
  return 'story'
}

export function ImageBatch({ product, edit, imageModel, textApi, visible }: {
  product: Project; edit: ProjectEdit; imageModel: ImageModel; textApi?: ApiSettings; visible: boolean
}) {
  const [batch, setBatch] = useState<Batch>()
  const [failures, setFailures] = useState<Failure[]>([])
  const [aiPlan, setAiPlan] = useState<ImagePlanResult>()
  const [planning, setPlanning] = useState(false)
  const [planError, setPlanError] = useState('')
  const [overrides, setOverrides] = useState<Record<string, boolean>>({})
  const active = useRef<AbortController>()
  const planRequest = useRef<AbortController>()
  const latest = useRef(product)
  latest.current = product
  const settings = useRef<HTMLDetailsElement>(null)
  const running = batch?.status === 'running'
  const elapsed = useElapsedSeconds(Boolean(running))
  useEffect(() => () => {
    active.current?.abort()
    planRequest.current?.abort()
  }, [])

  const missing = useMemo(() => (visible ? missingImageSlots(product) : []), [visible, product])
  const heuristic = useMemo(() => recommendImagePlan(product), [product])
  const hasTextModel = Boolean(textApi && modelConfigured(textApi))

  function effectiveDecision(slot: ImageSlot): ImageSlotDecision {
    return aiPlan?.decisions[slot.key] ?? heuristic.decisions[slot.key] ?? {
      key: slot.key, recommended: true, reason: '默认保留', source: 'heuristic',
    }
  }

  const selectedSlots = missing.filter(item => overrides[item.key] ?? effectiveDecision(item).recommended)
  const skippedCount = missing.length - selectedSlots.length
  const planSourceLabel = aiPlan ? 'AI 规划' : '智能规则'

  async function runPlan() {
    if (!textApi || !modelConfigured(textApi) || planning || running) return
    setPlanError('')
    const controller = new AbortController()
    planRequest.current = controller
    setPlanning(true)
    try {
      const result = await requestImagePlan({ api: textApi, project: latest.current, signal: controller.signal })
      if (controller.signal.aborted) return
      setAiPlan(result)
      setOverrides({})
    } catch (error) {
      if (!controller.signal.aborted) {
        setPlanError(error instanceof Error ? error.message : 'AI 智能规划失败，已保留本地规则建议。')
      }
    } finally {
      if (planRequest.current === controller) planRequest.current = undefined
      setPlanning(false)
    }
  }

  async function run(selected: ImageSlot[]) {
    if (!selected.length || active.current) return
    if (!modelConfigured(imageModel.api)) {
      if (settings.current) {
        settings.current.open = true
        settings.current.querySelector('input')?.focus()
      }
      return
    }

    const controller = new AbortController()
    const { signal } = controller
    active.current = controller
    const keys = new Set(selected.map(item => item.key))
    setFailures(old => old.filter(failure => !keys.has(failure.key)))
    let progress: Batch = { total: selected.length, processed: 0, filled: 0, skipped: 0, failed: 0, status: 'running' }
    setBatch(progress)
    try {
      for (const queued of selected) {
        if (signal.aborted) break
        const snapshot = latest.current
        const item = missingImageSlots(snapshot).find(candidate => candidate.key === queued.key)
        if (!item) {
          progress = { ...progress, processed: progress.processed + 1, skipped: progress.skipped + 1 }
          setBatch(progress)
          continue
        }
        setBatch({ ...progress, current: item.label })
        try {
          const data = await requestCover(imageModel.api, imagePrompt(snapshot, item), signal, fetch, slotOrientation(item))
          if (signal.aborted) break
          const maxEdge = item.kind === 'option' || item.kind === 'question' ? 840 : 1280
          const artwork = await prepareGeneratedImage(data, maxEdge)
          if (signal.aborted) break
          let inserted = false
          edit(current => {
            const next = fillImageSlot(current, item, artwork)
            inserted = next !== current
            return next
          })
          progress = { ...progress, processed: progress.processed + 1,
            filled: progress.filled + Number(inserted), skipped: progress.skipped + Number(!inserted) }
        } catch (error) {
          if (signal.aborted) break
          const message = error instanceof Error ? error.message : '图片生成失败。'
          setFailures(old => [...old, { key: item.key, label: item.label, message }])
          progress = { ...progress, processed: progress.processed + 1, failed: progress.failed + 1 }
          if (error instanceof ImageRequestError && error.pauseBatch) {
            progress = { ...progress, status: 'paused' }
            break
          }
        }
        setBatch(progress)
      }
    } finally {
      active.current = undefined
      setBatch({ ...progress, current: undefined, status: signal.aborted ? 'stopped' : progress.status === 'paused' ? 'paused' : 'done' })
    }
  }

  function setKeys(keys: string[], checked: boolean) {
    setOverrides(prev => {
      const next = { ...prev }
      for (const key of keys) next[key] = checked
      return next
    })
  }

  if (!visible && !running) return null
  const byKey = new Map(missing.map(item => [item.key, item]))
  const pendingFailures = failures.filter(failure => byKey.has(failure.key))
  const summary = batch && [
    batch.status === 'running' ? `正在处理 ${batch.processed} / ${batch.total}（已用时 ${formatElapsed(elapsed)}）` :
      batch.status === 'paused' ? '已暂停，请查看失败原因' : batch.status === 'stopped' ? '已停止补图' : '本轮处理完成',
    `已补 ${batch.filled} 张`,
    batch.failed > 0 ? `失败 ${batch.failed} 张` : '',
    batch.skipped > 0 ? `跳过 ${batch.skipped} 张` : '',
  ].filter(Boolean).join(' · ')

  const leadText = !missing.length
    ? '当前可展示的图片位置都已填写。'
    : skippedCount > 0
      ? `还有 ${missing.length} 个空白图片位置，已选 ${selectedSlots.length} 张（自动跳过 ${skippedCount} 处低必要位置）。`
      : `还有 ${missing.length} 个空白图片位置，已选中 ${selectedSlots.length} 张。每处会单独调用一次图片模型。`

  const groups = groupMeta
    .map(meta => ({ ...meta, items: missing.filter(item => groupOf(item.kind) === meta.id) }))
    .filter(group => group.items.length > 0)

  const renderSlotItem = (item: ImageSlot) => {
    const decision = effectiveDecision(item)
    const checked = overrides[item.key] ?? decision.recommended
    const snippet = slotSnippet(item)
    return <li key={item.key}>
      <label className="batch-slot-item">
        <input
          type="checkbox"
          checked={checked}
          disabled={running || planning}
          onChange={event => setKeys([item.key], event.target.checked)}
        />
        <div className="batch-slot-main">
          <div className="batch-slot-title">
            <strong>{item.label}</strong>
            <span className={`batch-slot-tag ${decision.recommended ? 'is-recommended' : 'is-skipped'}`}>
              {decision.recommended ? '推荐配图' : '建议跳过'}
            </span>
          </div>
          {snippet && <small className="batch-slot-snippet muted">{snippet}</small>}
          <small className="batch-slot-reason">{decision.reason}</small>
        </div>
      </label>
    </li>
  }

  return <section className="image-batch" aria-label="批量补图">
    <div className="image-batch-head">
      <span className="image-batch-icon"><Images size={19} /></span>
      <div><h2>AI 批量补图</h2>
        {visible && <p className="muted">{leadText}</p>}
        {visible && missing.length > 0 && (
          <small className="image-batch-tip muted">AI 仅生成文字配置与封面提示词（不会自动消耗额度生图）；纯文字版可直接导出使用，也可点右侧「一键补图」批量补图。</small>
        )}
      </div>
      <div className="image-batch-actions">
        {visible && missing.length > 0 && hasTextModel && (
          planning
            ? <button className="btn compact" type="button" onClick={() => planRequest.current?.abort()}>取消规划</button>
            : <button className="btn compact" type="button" disabled={running} onClick={() => void runPlan()}>
                <Sparkles size={14} />{aiPlan ? '重新 AI 规划' : 'AI 智能规划'}
              </button>
        )}
        {running
          ? <button className="btn compact" type="button" onClick={() => active.current?.abort()}>停止补图</button>
          : visible && <button className="btn solid compact" type="button" disabled={!selectedSlots.length || planning} onClick={() => void run(selectedSlots)}>
              {batch?.status === 'paused' || batch?.status === 'stopped' ? '继续补图' : '一键补图'}
            </button>}
      </div>
    </div>
    {batch && <div className="batch-status">
      {running && <progress aria-label="补图进度" max={batch.total} value={batch.processed} />}
      <p role="status">{summary}{batch.current ? ' · ' + batch.current : ''}</p>
    </div>}
    {visible && planError && <p className="error-text model-note" role="alert">{planError}</p>}
    {visible && missing.length > 0 && <details className="inline-settings batch-plan" open={skippedCount > 0 ? true : undefined}>
      <summary>补图清单（已选 {selectedSlots.length} / {missing.length}）<small>{planSourceLabel}</small></summary>
      <div className="batch-plan-body">
        {aiPlan?.summary && <p className="batch-plan-note muted">{aiPlan.summary}</p>}
        {!hasTextModel && <p className="batch-plan-note muted">当前按本地规则智能筛选；配置文字模型后可用「AI 智能规划」深度判断。</p>}
        <div className="batch-plan-bar">
          <button type="button" className="btn compact" disabled={running || planning} onClick={() => setOverrides({})}>恢复智能推荐</button>
          <button type="button" className="btn compact" disabled={running || planning} onClick={() => setKeys(missing.map(item => item.key), true)}>全选</button>
          <button type="button" className="btn compact" disabled={running || planning} onClick={() => setKeys(missing.map(item => item.key), false)}>全不选</button>
        </div>
        <div className="batch-slot-groups">
          {groups.map(group => {
            const groupKeys = group.items.map(item => item.key)
            const groupSelected = group.items.filter(item => overrides[item.key] ?? effectiveDecision(item).recommended).length
            const allGroupSelected = groupSelected === group.items.length
            if (group.id === 'option') {
              return <details key={group.id} className="batch-slot-group batch-option-group" open={groupSelected > 0 ? true : undefined}>
                <summary>
                  <span>{group.title} · 已选 {groupSelected} / {group.items.length}</span>
                  <small>{groupSelected === 0 ? '普通选项默认跳过，展开可按需勾选' : '含推荐选项，展开查看'}</small>
                </summary>
                <div className="batch-slot-group-head">
                  <span className="muted">点击选项可手动补充或取消</span>
                  <button type="button" className="btn compact" disabled={running || planning}
                    onClick={() => setKeys(groupKeys, !allGroupSelected)}>
                    {allGroupSelected ? '取消本组' : '全选本组'}
                  </button>
                </div>
                <ul className="batch-slot-list">{group.items.map(renderSlotItem)}</ul>
              </details>
            }
            return <section key={group.id} className="batch-slot-group">
              <div className="batch-slot-group-head">
                <strong>{group.title} · 已选 {groupSelected} / {group.items.length}</strong>
                <button type="button" className="btn compact" disabled={running || planning}
                  onClick={() => setKeys(groupKeys, !allGroupSelected)}>
                  {allGroupSelected ? '取消本组' : '全选本组'}
                </button>
              </div>
              <ul className="batch-slot-list">{group.items.map(renderSlotItem)}</ul>
            </section>
          })}
        </div>
      </div>
    </details>}
    {visible && pendingFailures.length > 0 && <details className="inline-settings" open={batch?.status === 'paused' ? true : undefined}>
      <summary>失败的图片（{pendingFailures.length}）</summary>
      <ul className="batch-failures">{pendingFailures.map(failure => <li key={failure.key}>
        <div><strong>{failure.label}</strong><small>{failure.message}</small></div>
        <button type="button" className="btn compact" aria-label={`重试 ${failure.label}`} disabled={running || planning}
          onClick={() => void run([byKey.get(failure.key)!])}>重试</button>
      </li>)}</ul>
    </details>}
    {visible && (missing.length > 0 || running) && <details ref={settings} className="inline-settings">
      <summary>图片模型设置 <small>{modelConfigured(imageModel.api) ? '已配置' : '待配置'}</small></summary>
      <ModelSettings {...imageModel} image />
    </details>}
  </section>
}
