import { useEffect, useState } from 'react'

export function useElapsedSeconds(active: boolean): number {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    if (!active) {
      setSeconds(0)
      return
    }
    setSeconds(0)
    const started = Date.now()
    const timer = window.setInterval(() => {
      setSeconds(Math.max(1, Math.floor((Date.now() - started) / 1000)))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [active])
  return seconds
}

export function formatElapsed(seconds: number): string {
  if (seconds < 60) return `${seconds} 秒`
  const mins = Math.floor(seconds / 60)
  const rem = seconds % 60
  return `${mins} 分 ${rem} 秒`
}

export function GenerationProgress({
  active,
  stage,
  estimate,
  current,
  total,
  onCancel,
  cancelLabel = '取消生成',
  liveRole = 'status',
}: {
  active: boolean
  stage: string
  estimate?: string
  current?: number
  total?: number
  onCancel?: () => void
  cancelLabel?: string
  liveRole?: 'status' | 'none'
}) {
  const elapsed = useElapsedSeconds(active)
  if (!active) return null
  const slowHint = elapsed >= 45 ? ' · 模型正在输出较长配置，连接正常请稍候…' : ''
  const meta = [`已用时 ${formatElapsed(elapsed)}`, estimate].filter(Boolean).join(' · ') + slowHint
  const determinate = typeof current === 'number' && typeof total === 'number' && total > 0

  return (
    <div className="gen-progress" role={liveRole === 'status' ? 'status' : undefined}>
      <div className="gen-progress-head">
        <span className="gen-progress-dot" aria-hidden="true" />
        <div className="gen-progress-text">
          <strong>{stage || '正在生成…'}</strong>
          <small className="muted">{meta}</small>
        </div>
        {onCancel && (
          <button type="button" className="btn compact" onClick={onCancel}>
            {cancelLabel}
          </button>
        )}
      </div>
      <progress
        className="gen-progress-bar"
        aria-label={stage || '生成进度'}
        max={determinate ? total : undefined}
        value={determinate ? current : undefined}
      />
    </div>
  )
}
