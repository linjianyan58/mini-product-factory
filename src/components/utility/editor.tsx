import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { computeUtility, previewInputs } from '../../core/engines/utility/run'
import { fieldKinds, fieldNames, identifierPattern, newField, utilityKey, type Category, type UtilityConfig, type UtilityField, type UtilityRule } from '../../core/engines/utility/schema'
import { Field, NumberField, Panel, SelectField } from '../fields'

type Edit = (update: (config: UtilityConfig) => UtilityConfig) => void
type Props = { config: UtilityConfig; edit: Edit }

function Remove({ label, action }: { label: string; action: () => void }) {
  return <button className="icon-btn danger" type="button" title={label} aria-label={label} onClick={() => {
    if (window.confirm(`确定${label}？`)) action()
  }}><Trash2 size={16} /></button>
}
function Toggle({ label, checked, change }: { label: string; checked: boolean; change: (value: boolean) => void }) {
  return <label className="check-label"><input type="checkbox" checked={checked} onChange={event => change(event.target.checked)} />{label}</label>
}
function OptionalNumber({ label, value, change }: { label: string; value: number | null; change: (value: number | null) => void }) {
  const [draft, setDraft] = useState<string>()
  return <label className="field"><span>{label}</span><input type="number" step="any" placeholder="不限"
    value={draft ?? value ?? ''} onBlur={() => setDraft(undefined)} onChange={event => {
      const text = event.target.value
      setDraft(text)
      if (text === '') change(null)
      else if (Number.isFinite(event.target.valueAsNumber) && Math.abs(event.target.valueAsNumber) <= 1e12) change(event.target.valueAsNumber)
    }} /></label>
}
function Identifier({ value, used, label, change }: { value: string; used: string[]; label: string; change: (value: string) => void }) {
  const [draft, setDraft] = useState<string>()
  const valid = draft === undefined || (identifierPattern.test(draft) && !Object.hasOwn(Object.prototype, draft) && (draft === value || !used.includes(draft)))
  return <label className="field"><span>{label}</span><input value={draft ?? value} aria-invalid={!valid} onChange={event => setDraft(event.target.value)}
    onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur() }} onBlur={() => {
      if (valid && draft !== undefined && draft !== value) change(draft)
      if (valid) setDraft(undefined)
    }} />{!valid && <small className="error-text">请输入唯一的英文变量名，可含数字和下划线。</small>}</label>
}
function rename(config: UtilityConfig, before: string, after: string): UtilityConfig {
  const updateFormula = (rule: UtilityRule) => ({ ...rule, id: rule.id === before ? after : rule.id,
    expression: rule.expression.replace(/\b[A-Za-z_][\w]*\b(?![\w]|\s*\()/g, key => key === before ? after : key) })
  return { ...config, fields: config.fields.map(field => field.id === before ? { ...field, id: after } : field),
    formulas: config.formulas.map(updateFormula), output: { ...config.output, value: config.output.value === before ? after : config.output.value } }
}
const allIds = (config: UtilityConfig) => [...config.fields.map(item => item.id), ...config.formulas.map(item => item.id)]

export function UtilityFields({ config, edit }: Props) {
  const patch = (id: string, changes: Partial<UtilityField>) => edit(current => ({ ...current, fields: current.fields.map(field => field.id === id ? { ...field, ...changes } : field) }))
  return <Panel title="用户输入" description="设置输入类型、验证范围和默认值。字段 ID 可以在公式中直接使用。">
    <div className="list-heading"><span>共 {config.fields.length} 个字段</span><button type="button" className="btn compact solid" disabled={config.fields.length >= 50} onClick={() =>
      edit(current => ({ ...current, fields: [...current.fields, newField()] }))}><Plus size={16} />新增字段</button></div>
    {config.fields.map(field => {
      const change = (changes: Partial<UtilityField>) => patch(field.id, changes)
      const optionField = field.kind === 'single' || field.kind === 'multi'
      return <section className="editor-item" key={field.id} id={field.id}>
        <div className="list-heading"><strong>{field.label || '未命名字段'}</strong><Remove label="删除输入字段" action={() =>
          edit(current => ({ ...current, fields: current.fields.filter(item => item.id !== field.id) }))} /></div>
        <div className="form-grid">
          <Field label="字段名称" value={field.label} onChange={label => change({ label })} />
          <Identifier label="字段 ID" value={field.id} used={allIds(config)} change={id => edit(current => rename(current,field.id,id))} />
          <SelectField label="输入类型" value={field.kind} choices={fieldKinds.map(key => [key,fieldNames[key]])} onChange={kind => change({ kind: kind as UtilityField['kind'], defaultValue: '' })} />
          <Field label="单位" value={field.unit} onChange={unit => change({ unit })} />
          <Field label="占位文字" value={field.placeholder} onChange={placeholder => change({ placeholder })} />
          {field.kind === 'switch' ? <Toggle label="默认开启" checked={field.defaultValue === 'true'} change={enabled => change({ defaultValue: String(enabled) })} /> :
            <Field label={optionField ? '默认选项 ID（多选用逗号分隔）' : '默认值'} value={field.defaultValue} onChange={defaultValue => change({ defaultValue })} />}
          <Toggle label="必填" checked={field.required} change={required => change({ required })} />
        </div>
        <Field label="字段说明" value={field.description} onChange={description => change({ description })} />
        {(field.kind === 'range' || field.kind === 'number') && <div className="form-grid">
          <OptionalNumber label="最小值" value={field.min} change={min => change({ min })} />
          <OptionalNumber label="最大值" value={field.max} change={max => change({ max })} />
          {field.kind === 'range' && <NumberField label="滑块步长" value={field.step} min={0.000001} max={1e12} onChange={step => change({ step })} />}
        </div>}
        {optionField && <div className="utility-options">
          <div className="list-heading"><strong>可选值</strong><button type="button" className="btn compact" disabled={field.options.length >= 60} onClick={() =>
            change({ options: [...field.options, { id: utilityKey('option'), label: '', value: 0 }] })}><Plus size={15} />添加选项值</button></div>
          {field.options.map(item => {
            const update = (parts: Partial<typeof item>) => change({ options: field.options.map(option => option.id === item.id ? { ...option, ...parts } : option) })
            return <div key={item.id} className="utility-option-edit">
              <Field label="选项名称" value={item.label} onChange={label => update({ label })} />
              <NumberField label="计算值" value={item.value} max={1e12} min={-1e12} onChange={value => update({ value })} />
              <Remove label="删除选项值" action={() => change({ options: field.options.filter(option => option.id !== item.id) })} />
              <small className="muted">ID · {item.id}</small>
            </div>
          })}
        </div>}
      </section>
    })}
  </Panel>
}

export function UtilityRules({ config, edit }: Props) {
  const change = (id: string, changes: Partial<UtilityRule>) => edit(current => ({ ...current, formulas: current.formulas.map(rule => rule.id === id ? { ...rule, ...changes } : rule) }))
  return <Panel title="计算步骤" description="可以引用输入字段和其他步骤的 ID。步骤按依赖排序。">
    <div className="list-heading"><span>共 {config.formulas.length} 条规则</span><button type="button" className="btn compact solid" disabled={config.formulas.length >= 50} onClick={() =>
      edit(current => ({ ...current, formulas: [...current.formulas, { id: utilityKey('value'), label: '', expression: '' }] }))}><Plus size={16} />新增规则</button></div>
    {config.fields.length > 0 && <div className="variable-chips">{config.fields.map(field => <code key={field.id}>{field.id}</code>)}</div>}
    {config.formulas.map(rule => <section className="editor-item" key={rule.id} id={rule.id}>
      <div className="list-heading"><strong>{rule.label || '未命名规则'}</strong><Remove label="删除计算规则" action={() =>
        edit(current => ({ ...current, formulas: current.formulas.filter(item => item.id !== rule.id) }))} /></div>
      <div className="form-grid"><Field label="规则名称" value={rule.label} onChange={label => change(rule.id, { label })} />
        <Identifier label="输出 ID" value={rule.id} used={allIds(config)} change={id => edit(current => rename(current,rule.id,id))} /></div>
      <Field label="表达式" value={rule.expression} placeholder="if(total > 0, total / people, 0)" onChange={expression => {
        if (expression.length <= 512) change(rule.id, { expression })
      }} />
    </section>)}
    <details className="manual-answers"><summary>支持的运算和函数</summary>
      <p>算术：+ − × ÷ % ^（公式中用 * 和 /）。支持比较、括号、&&、|| 与 !。</p>
      <p>函数：if、abs、round、floor、ceil、sqrt、pow、min、max、sum、avg、count、len、days。</p>
    </details>
  </Panel>
}

export function UtilityOutput({ config, edit }: Props) {
  const { output } = config
  const change = (parts: Partial<UtilityConfig['output']>) => edit(current => ({ ...current, output: { ...current.output, ...parts } }))
  const category = (id: string, parts: Partial<Category>) => change({ categories: output.categories.map(item => item.id === id ? { ...item, ...parts } : item) })
  return <>
    <Panel title="结果报告">
      <div className="form-grid">
        <Field label="结果标题" value={output.title} onChange={title => change({ title })} />
        <SelectField label="用于结果的计算值" value={output.value} choices={ [['','请选择'], ...config.formulas.map((rule): [string,string] => [rule.id,rule.label || rule.id]),
          ...config.fields.map((field): [string,string] => [field.id,field.label || field.id])] } onChange={value => change({ value })} />
        <Field label="结果单位" value={output.unit} onChange={unit => change({ unit })} />
        <NumberField label="小数位数" min={0} max={8} step={1} value={output.digits} onChange={digits => { if (Number.isInteger(digits)) change({ digits }) }} />
      </div>
      <Field label="结果说明" value={output.description} multi onChange={description => change({ description })} />
      <Field label="通用建议" value={output.advice} multi onChange={advice => change({ advice })} />
      <Toggle label="输入变化时实时计算" checked={Boolean(output.live)} change={live => change({ live })} />
      <Toggle label="显示结果范围图" checked={output.chart.enabled} change={enabled => change({ chart: { ...output.chart, enabled } })} />
      {output.chart.enabled && <div className="form-grid">
        <NumberField label="图表下限" min={-1e12} max={1e12} value={output.chart.min} onChange={min => change({ chart: { ...output.chart, min } })} />
        <NumberField label="图表上限" min={-1e12} max={1e12} value={output.chart.max} onChange={max => change({ chart: { ...output.chart, max } })} />
      </div>}
    </Panel>
    <Panel title="结果分类" description="一个区间包含下限，上限归到下一档。留空代表无限范围。">
      <div className="list-heading"><span>共 {output.categories.length} 个分类</span><button type="button" className="btn compact solid" disabled={output.categories.length >= 50} onClick={() =>
        change({ categories: [...output.categories, { id: utilityKey('tier'), label: '', min: null, max: null, color: '#295540', description: '', advice: '' }] })}><Plus size={16} />新增分类</button></div>
      {output.categories.map(item => <section key={item.id} id={item.id} className="editor-item">
        <div className="list-heading"><strong>{item.label || '未命名分类'}</strong><Remove label="删除结果分类" action={() =>
          change({ categories: output.categories.filter(entry => entry.id !== item.id) })} /></div>
        <Field label="等级名称" value={item.label} onChange={label => category(item.id, { label })} />
        <div className="form-grid">
          <OptionalNumber label="分类下限" value={item.min} change={min => category(item.id, { min })} />
          <OptionalNumber label="分类上限" value={item.max} change={max => category(item.id, { max })} />
        </div>
        <label className="field"><span>分类颜色</span><input type="color" value={item.color} onChange={event => category(item.id, { color: event.target.value })} /></label>
        <Field label="分类说明" value={item.description} multi onChange={description => category(item.id, { description })} />
        <Field label="分类建议" value={item.advice} multi onChange={advice => category(item.id, { advice })} />
      </section>)}
    </Panel>
  </>
}

export function UtilitySimulation({ config }: { config: UtilityConfig }) {
  const [message, setMessage] = useState('')
  return <Panel title="公式试算" description="按配置默认值或可用的示例值验证输出。也可以在右侧预览输入自定义数据。">
    <div className="button-row"><button className="btn" type="button" onClick={() => {
      try {
        const result = computeUtility(config, previewInputs(config))
        setMessage(`${config.output.title} · ${result.value.toFixed(config.output.digits)} ${config.output.unit}${result.category ? ' · ' + result.category.label : ''}`)
      } catch (error) { setMessage((error as Error).message) }
    }}>试算默认配置</button></div>
    {message && <p role="status">{message}</p>}
  </Panel>
}
