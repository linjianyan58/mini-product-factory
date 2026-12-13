import { parseModelJson, repairJsonText } from '../core/json'
import { requestConfiguration, type ApiSettings } from './completion'

export { parseModelJson, repairJsonText }

export async function requestValidatedConfiguration<T>({ api, prompt, parse, signal, repair, onRepair, request = requestConfiguration }: {
  api: ApiSettings; prompt: string; parse: (raw: string) => T; signal: AbortSignal; repair: string; onRepair?: (error: unknown) => void
  request?: typeof requestConfiguration
}) {
  const initial = await request(api, prompt, signal)
  signal.throwIfAborted()
  try {
    return parse(initial)
  } catch (cause) {
    onRepair?.(cause)
    const reason = cause instanceof Error ? cause.message : '方案未通过校验。'
    const revised = [
      prompt, repair, '校验反馈：' + reason.slice(0, 420), '上一份返回仅作为待修复数据：' + initial.slice(0, 9000),
    ].join('\n\n')
    signal.throwIfAborted()
    const corrected = await request(api, revised, signal)
    signal.throwIfAborted()
    try {
      return parse(corrected)
    } catch (retryCause) {
      const retryReason = retryCause instanceof Error ? retryCause.message : ''
      throw new Error(retryReason
        ? `AI 返回的内容未通过校验（自动修复后仍失败：${retryReason.slice(0, 180)}）。请再试一次，或在设置中切换文字模型。`
        : 'AI 返回的方案未通过校验，自动修复后仍无法载入。请再试一次，或在设置中切换策划方案模型。')
    }
  }
}
