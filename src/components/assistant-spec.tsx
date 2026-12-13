import { parseCustomResultFields, type AssistantSpec } from '../core/assistant'
import type { EngineId } from '../core/engines/registry'
import { SelectField } from './fields'

export type SpecDraft = {
  productName: string
  questionCount: string
  minOptions: string
  resultCount: string
  storyMinChars: string
  customFields: string
}

export function initialSpecDraft(quizDefaults = false): SpecDraft {
  return {
    productName: '',
    questionCount: '',
    minOptions: quizDefaults ? '4' : '',
    resultCount: '',
    storyMinChars: quizDefaults ? '80' : '',
    customFields: '',
  }
}

const positiveInt = (value: string, min: number, max: number): number | undefined => {
  const num = Number(value.trim())
  if (!value.trim() || !Number.isFinite(num)) return undefined
  const rounded = Math.round(num)
  return rounded >= min && rounded <= max ? rounded : undefined
}

export function toAssistantSpec(draft: SpecDraft, engine?: EngineId): AssistantSpec {
  const spec: AssistantSpec = {}
  const name = draft.productName.trim()
  if (name) spec.productName = name
  if (!engine || engine === 'quiz') {
    const questionCount = positiveInt(draft.questionCount, 1, 50)
    const minOptions = positiveInt(draft.minOptions, 2, 8)
    const resultCount = positiveInt(draft.resultCount, 2, 20)
    const storyMinChars = positiveInt(draft.storyMinChars, 20, 2000)
    const customResultFields = parseCustomResultFields(draft.customFields)
    if (questionCount !== undefined) spec.questionCount = questionCount
    if (minOptions !== undefined) spec.minOptions = minOptions
    if (resultCount !== undefined) spec.resultCount = resultCount
    if (storyMinChars !== undefined) {
      spec.storyMinChars = storyMinChars
      spec.storyMaxChars = Math.max(storyMinChars + 40, Math.round(storyMinChars * 1.4))
    }
    if (customResultFields.length) spec.customResultFields = customResultFields
  }
  return spec
}

export function AssistantSpecFields({
  draft,
  onChange,
  engine,
  disabled,
}: {
  draft: SpecDraft
  onChange: (next: SpecDraft) => void
  engine?: EngineId
  disabled?: boolean
}) {
  const update = (patch: Partial<SpecDraft>) => onChange({ ...draft, ...patch })
  const showQuizFields = !engine || engine === 'quiz'
  return (
    <div className="assistant-spec">
      <div className="assistant-spec-grid">
        <label className="field">
          <span>锁定产品名称（选填）</span>
          <input
            type="text"
            value={draft.productName}
            disabled={disabled}
            maxLength={60}
            placeholder="留空由 AI 拟定；填写后禁止 AI 改名"
            onChange={event => update({ productName: event.target.value })}
          />
        </label>
        {showQuizFields && (
          <>
            <SelectField
              label="每题最少选项数"
              value={draft.minOptions}
              disabled={disabled}
              choices={[
                ['4', '至少 4 个选项（A/B/C/D）'],
                ['3', '至少 3 个选项（A/B/C）'],
                ['2', '至少 2 个选项（A/B）'],
                ['', '不额外限制'],
              ]}
              onChange={minOptions => update({ minOptions })}
            />
            <label className="field">
              <span>期望题目数（选填）</span>
              <input
                type="number"
                min={1}
                max={50}
                step={1}
                disabled={disabled}
                value={draft.questionCount}
                placeholder="如 8（留空自动决定）"
                onChange={event => update({ questionCount: event.target.value })}
              />
            </label>
            <label className="field">
              <span>期望结果数（选填）</span>
              <input
                type="number"
                min={2}
                max={20}
                step={1}
                disabled={disabled}
                value={draft.resultCount}
                placeholder="如 6（留空自动决定）"
                onChange={event => update({ resultCount: event.target.value })}
              />
            </label>
            <label className="field">
              <span>结果描述最少字数（选填）</span>
              <input
                type="number"
                min={20}
                max={2000}
                step={10}
                disabled={disabled}
                value={draft.storyMinChars}
                placeholder="如 80（留空不校验）"
                onChange={event => update({ storyMinChars: event.target.value })}
              />
            </label>
            <label className="field assistant-spec-wide">
              <span>要求的结果字段（顿号/逗号分隔，最多 6 项）</span>
              <input
                type="text"
                disabled={disabled}
                maxLength={120}
                value={draft.customFields}
                placeholder="如：今生天赋、小缺点、最配伙伴（会自动映射进报告字段并校验非空）"
                onChange={event => update({ customFields: event.target.value })}
              />
            </label>
          </>
        )}
      </div>
    </div>
  )
}
