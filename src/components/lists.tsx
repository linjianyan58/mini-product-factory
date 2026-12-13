import { useState, type ReactNode } from 'react'
import { ChevronDown, ChevronUp, Copy, GripVertical, Plus, Trash2 } from 'lucide-react'
import type { Option, Product, Question, QuizResult, StoryComposer, StoryFragment, StoryFragmentSlot } from '../core/schema'
import { storyFragmentSlots } from '../core/schema'
import { storySlotLabels } from '../core/story-composer'
import { newOption, newQuestion, newResult, uid } from '../services/products'
import { Field, ImageField, NumberField, Panel, SelectField } from './fields'

type Edit = (update: (current: Product) => Product) => void
type Props = { product: Product; edit: Edit; target?: string }

function move<T>(list: T[], from: number, to: number) {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list
  const copy = [...list]
  const [item] = copy.splice(from, 1)
  copy.splice(to, 0, item)
  return copy
}

function RowButtons({ index, count, moveTo, onCopy, onDelete, noun }: {
  index: number; count: number; moveTo?: (to: number) => void; onCopy?: () => void; onDelete: () => void; noun: string
}) {
  return <div className="row-buttons">
    {moveTo && <>
      <button className="icon-btn" type="button" aria-label={`上移${noun}`} title="上移" disabled={index === 0} onClick={() => moveTo(index - 1)}><ChevronUp size={16} /></button>
      <button className="icon-btn" type="button" aria-label={`下移${noun}`} title="下移" disabled={index === count - 1} onClick={() => moveTo(index + 1)}><ChevronDown size={16} /></button>
    </>}
    {onCopy && <button className="icon-btn" type="button" aria-label={`复制${noun}`} title="复制" onClick={onCopy}><Copy size={15} /></button>}
    <button className="icon-btn danger" type="button" aria-label={`删除${noun}`} title="删除" onClick={() => { if (window.confirm(`确定删除这个${noun}？`)) onDelete() }}><Trash2 size={16} /></button>
  </div>
}

function ListHeading({ count, noun, add }: { count: number; noun: string; add: () => void }) {
  return <div className="list-heading"><span>共 {count} {noun}</span><button className="btn compact solid" type="button" onClick={add}><Plus size={16} />新增{noun.replace(/^[道个种]/, '')}</button></div>
}

function EmptyList({ children }: { children: ReactNode }) {
  return <p className="empty-list">{children}</p>
}

export function QuestionsEditor({ product, edit, target }: Props) {
  const [open, setOpen] = useState<string | undefined>(target || product.questions[0]?.id)
  const [dragged, setDragged] = useState('')
  const [over, setOver] = useState('')
  const update = (fn: (items: Question[]) => Question[]) => edit(current => ({ ...current, questions: fn(current.questions) }))
  const patch = (id: string, fn: (item: Question) => Question) => update(items => items.map(item => item.id === id ? fn(item) : item))
  const add = () => {
    const question = newQuestion(product)
    update(items => [...items, question])
    setOpen(question.id)
  }
  return <>
    <ListHeading count={product.questions.length} noun="道题目" add={add} />
    {!product.questions.length && <EmptyList>添加一道单选题，然后设置选项和对应分值。</EmptyList>}
    {product.questions.map((question, index) => <section className={`list-card ${over === question.id && dragged !== question.id ? 'drag-over' : ''}`} key={question.id} id={question.id}
      onDragOver={event => { if (dragged) { event.preventDefault(); setOver(question.id) } }}
      onDrop={event => { event.preventDefault(); if (dragged) update(items => move(items, items.findIndex(item => item.id === dragged), index)); setOver(''); setDragged('') }}>
      <header className="list-card-head">
        <span className="drag-handle" draggable title="拖动调整题目顺序" onDragStart={event => {
          event.dataTransfer.effectAllowed = 'move'
          event.dataTransfer.setData('text/plain', question.id)
          setDragged(question.id)
        }} onDragEnd={() => { setOver(''); setDragged('') }}><GripVertical size={17} /></span>
        <button type="button" className="row-toggle" aria-expanded={open === question.id} onClick={() => setOpen(open === question.id ? undefined : question.id)}>
          <span className="row-index">{String(index + 1).padStart(2,'0')}</span><strong>{question.title || '未命名题目'}</strong>
          <span className="muted">{question.options.length} 项</span><ChevronDown size={16} />
        </button>
        <RowButtons index={index} count={product.questions.length} noun="题目" moveTo={to => update(items => move(items, index, to))}
          onCopy={() => { const copy = { ...structuredClone(question), id: uid(), options: question.options.map(option => ({ ...structuredClone(option), id: uid() })) }; update(items => [...items.slice(0,index + 1), copy, ...items.slice(index + 1)]); setOpen(copy.id) }}
          onDelete={() => update(items => items.filter(item => item.id !== question.id))} />
      </header>
      {open === question.id && <div className="list-body">
        <Field label="题目标题" value={question.title} onChange={title => patch(question.id, item => ({ ...item, title }))} />
        <Field label="题目描述" value={question.description} multi onChange={description => patch(question.id, item => ({ ...item, description }))} />
        <ImageField label="题目图片" value={question.image} onChange={image => patch(question.id, item => ({ ...item, image }))} />
        <div className="list-heading option-heading"><strong>选项与分值</strong><button type="button" className="btn compact" onClick={() => patch(question.id, item => ({ ...item, options: [...item.options, newOption(product)] }))}><Plus size={15} />新增选项</button></div>
        {question.options.map((option, oi) => {
          const modify = (changes: Partial<Option>) => patch(question.id, item => ({ ...item, options: item.options.map(entry => entry.id === option.id ? { ...entry, ...changes } : entry) }))
          return <div className="option-editor" key={option.id}>
            <div className="list-heading"><strong>选项 {oi + 1}</strong><RowButtons index={oi} count={question.options.length} noun="选项" moveTo={to => patch(question.id, item => ({ ...item, options: move(item.options, oi, to) }))}
              onDelete={() => patch(question.id, item => ({ ...item, options: item.options.filter(entry => entry.id !== option.id) }))} /></div>
            <Field label="选项文字" value={option.text} onChange={text => modify({ text })} />
            <Field label="选项描述" value={option.description} onChange={description => modify({ description })} />
            <ImageField label="选项图片" value={option.image} onChange={image => modify({ image })} />
            <div className="form-grid compact-grid">
              {product.dimensions.map(dimension => <NumberField key={dimension.id} label={dimension.name || '未命名维度'} value={option.scores[dimension.id] ?? 0}
                onChange={value => modify({ scores: { ...option.scores, [dimension.id]: value } })} />)}
            </div>
            {!product.dimensions.length && <small className="muted">在评分维度中添加维度，即可为此选项设置分值。</small>}
          </div>
        })}
      </div>}
    </section>)}
  </>
}

export function DimensionsEditor({ product, edit }: Props) {
  const add = () => {
    const dimension = { id: uid(), name: '', description: '' }
    edit(current => ({ ...current, dimensions: [...current.dimensions, dimension],
      questions: current.questions.map(question => ({ ...question, options: question.options.map(option => ({ ...option, scores: { ...option.scores, [dimension.id]: 0 } })) })),
      results: current.results.map(result => ({ ...result, profile: { ...result.profile, [dimension.id]: 50 }, weights: { ...result.weights, [dimension.id]: 1 } })),
    }))
  }
  const remove = (id: string) => {
    const without = (record: Record<string, number>) => Object.fromEntries(Object.entries(record).filter(([key]) => key !== id))
    edit(current => ({ ...current, dimensions: current.dimensions.filter(item => item.id !== id),
      questions: current.questions.map(question => ({ ...question, options: question.options.map(option => ({ ...option, scores: without(option.scores) })) })),
      results: current.results.map(result => ({ ...result, profile: without(result.profile), weights: without(result.weights) })),
    }))
  }
  return <>
    <ListHeading count={product.dimensions.length} noun="个评分维度" add={add} />
    {!product.dimensions.length && <EmptyList>添加至少一个维度，用它关联题目选项分值与结果画像。</EmptyList>}
    {product.dimensions.map((item, index) => {
      const modify = (changes: Partial<typeof item>) => edit(current => ({ ...current, dimensions: current.dimensions.map(dimension => dimension.id === item.id ? { ...dimension, ...changes } : dimension) }))
      return <div key={item.id} className="list-card" id={item.id}>
        <div className="list-card-head dimension-head"><strong>{item.name || `维度 ${index + 1}`}</strong>
          <RowButtons index={index} count={product.dimensions.length} noun="评分维度及关联分值" onDelete={() => remove(item.id)} /></div>
        <div className="list-body"><Field label="维度名称" value={item.name} onChange={name => modify({ name })} />
          <Field label="维度说明" value={item.description} multi onChange={description => modify({ description })} /></div>
      </div>
    })}
  </>
}

export function ResultsEditor({ product, edit, target }: Props) {
  const [open, setOpen] = useState<string | undefined>(target || product.results[0]?.id)
  const { era, identity, occupation, traits, story, wish, mapping } = product.reportLabels
  const resultFields = [
    ['name','结果名称',false], ['subtitle','副标题',false], ['era',era || '背景',false], ['identity',identity || '身份',false],
    ['occupation',occupation || '职业',false], ['traits',traits || '特点',false], ['story',story || '故事',true],
    ['wish',wish || '心愿',true], ['mapping',mapping || '关联',true],
  ] as const
  const update = (fn: (items: QuizResult[]) => QuizResult[]) => edit(current => ({ ...current, results: fn(current.results) }))
  return <>
    <ListHeading count={product.results.length} noun="种结果" add={() => { const result = newResult(product); update(items => [...items,result]); setOpen(result.id) }} />
    {!product.results.length && <EmptyList>添加结果并设置画像，让测试能为不同的答案给出报告。</EmptyList>}
    {product.results.map((result, index) => {
      const modify = (changes: Partial<QuizResult>) => update(items => items.map(entry => entry.id === result.id ? { ...entry, ...changes } : entry))
      return <section className="list-card" id={result.id} key={result.id}>
        <header className="list-card-head">
          <button type="button" className="row-toggle" aria-expanded={open === result.id} onClick={() => setOpen(open === result.id ? undefined : result.id)}>
            <span className="row-index">{String(index + 1).padStart(2,'0')}</span><strong>{result.name || '未命名结果'}</strong><ChevronDown size={16} />
          </button>
          <RowButtons index={index} count={product.results.length} noun="结果" moveTo={to => update(items => move(items,index,to))}
            onCopy={() => { const copy = { ...structuredClone(result), id: uid(), name: result.name + '（副本）' }; update(items => [...items.slice(0,index+1), copy, ...items.slice(index+1)]); setOpen(copy.id) }}
            onDelete={() => update(items => items.filter(entry => entry.id !== result.id))} />
        </header>
        {open === result.id && <div className="list-body">
          <div className="form-grid">{resultFields.slice(0,6).map(([key,label,multi]) => <Field key={key} label={label} value={result[key]} multi={multi} onChange={value => modify({ [key]: value })} />)}</div>
          {resultFields.slice(6).map(([key,label,multi]) => <Field key={key} label={label} value={result[key]} multi={multi} onChange={value => modify({ [key]: value })} />)}
          <Field label="关键词（用逗号分隔）" value={result.keywords.join('，')} onChange={value => modify({ keywords: value.split(/[，,]/) })} />
          <ImageField label="结果封面" value={result.image} onChange={image => modify({ image })} />
          <Panel title="维度画像与匹配权重" description="画像范围为 0–100。权重越高，该维度对本结果的匹配影响越大。">
            {product.dimensions.map(dimension => <div className="form-grid" key={dimension.id}>
              <NumberField label={`${dimension.name} · 画像`} value={result.profile[dimension.id] ?? 50} min={0} max={100} onChange={value => modify({ profile: { ...result.profile, [dimension.id]: value } })} />
              <NumberField label={`${dimension.name} · 权重`} value={result.weights[dimension.id] ?? 1} min={0} onChange={value => modify({ weights: { ...result.weights, [dimension.id]: value } })} />
            </div>)}
            {!product.dimensions.length && <small className="muted">添加评分维度后即可设置画像与权重。</small>}
          </Panel>
        </div>}
      </section>
    })}
    <StoryComposerEditor product={product} edit={edit} />
  </>
}

function StoryComposerEditor({ product, edit }: { product: Product; edit: Edit }) {
  const composer: StoryComposer = product.storyComposer ?? { enabled: false, title: '专属故事拼接', fragments: [] }
  const patch = (changes: Partial<StoryComposer>) => edit(current => ({
    ...current,
    storyComposer: { ...(current.storyComposer ?? { enabled: false, title: '专属故事拼接', fragments: [] }), ...changes },
  }))
  const updateFragments = (fn: (items: StoryFragment[]) => StoryFragment[]) => patch({ fragments: fn(composer.fragments) })
  const addFragment = () => updateFragments(items => [...items, {
    id: uid(), slot: 'opening', title: '', text: '', priority: 10,
  }])
  const slotChoices: [string, string][] = storyFragmentSlots.map(slot => [slot, storySlotLabels[slot]])
  const dimChoices: [string, string][] = [['', '不限维度'], ...product.dimensions.map(d => [d.id, d.name || d.id] as [string, string])]
  const questionChoices: [string, string][] = [['', '不限题目'], ...product.questions.map((q, i) => [q.id, `第 ${i + 1} 题 · ${q.title || q.id}`] as [string, string])]
  return <Panel title="故事片段拼接（扩展）" description="不改变原有评分与结果匹配，按答题维度分数或特定选项动态组合预设故事片段。">
    <label className="check">
      <input type="checkbox" checked={composer.enabled} onChange={event => patch({ enabled: event.target.checked })} />
      <span>在结果页启用动态故事片段拼接</span>
    </label>
    {composer.enabled && <>
      <Field label="拼接区块标题" value={composer.title} onChange={title => patch({ title })} placeholder="例如：前世记忆碎片拼接" />
      <ListHeading count={composer.fragments.length} noun="条故事片段" add={addFragment} />
      {!composer.fragments.length && <EmptyList>添加序幕、转折、细节或收束片段，系统将按优先级选取每槽位最匹配的一条。</EmptyList>}
      {composer.fragments.map((fragment, index) => {
        const modify = (changes: Partial<StoryFragment>) => updateFragments(items => items.map(item => item.id === fragment.id ? { ...item, ...changes } : item))
        const matchedQuestion = product.questions.find(q => q.id === fragment.questionId)
        const optionChoices: [string, string][] = matchedQuestion
          ? [['', '任意选项'], ...matchedQuestion.options.map((o, i) => [o.id, `${String.fromCharCode(65 + (i % 26))}. ${o.text || o.id}`] as [string, string])]
          : [['', '请先选择题目']]
        return <div className="list-card" key={fragment.id}>
          <div className="list-card-head">
            <strong>{storySlotLabels[fragment.slot]} · {fragment.title || `片段 ${index + 1}`}</strong>
            <RowButtons index={index} count={composer.fragments.length} noun="故事片段" onDelete={() => updateFragments(items => items.filter(item => item.id !== fragment.id))} />
          </div>
          <div className="list-body">
            <div className="form-grid">
              <SelectField label="故事槽位" value={fragment.slot} choices={slotChoices} onChange={value => modify({ slot: value as StoryFragmentSlot })} />
              <Field label="片段小标题" value={fragment.title} onChange={title => modify({ title })} placeholder="如：起笔 · 未绘之岸" />
              <NumberField label="优先级（0–100）" value={fragment.priority ?? 10} min={0} max={100} step={1} onChange={priority => modify({ priority })} />
            </div>
            <div className="form-grid">
              <SelectField label="触发维度（可选）" value={fragment.dimensionId ?? ''} choices={dimChoices} onChange={value => modify({ dimensionId: value || undefined })} />
              <NumberField label="最低分（0–100）" value={fragment.minScore ?? 0} min={0} max={100} onChange={minScore => modify({ minScore })} />
              <NumberField label="最高分（0–100）" value={fragment.maxScore ?? 100} min={0} max={100} onChange={maxScore => modify({ maxScore })} />
            </div>
            <div className="form-grid">
              <SelectField label="触发题目（可选）" value={fragment.questionId ?? ''} choices={questionChoices} onChange={value => modify({ questionId: value || undefined, optionId: undefined })} />
              <SelectField label="触发选项（可选）" value={fragment.optionId ?? ''} choices={optionChoices} disabled={!matchedQuestion} onChange={value => modify({ optionId: value || undefined })} />
            </div>
            <Field label="片段正文" value={fragment.text} multi onChange={text => modify({ text })} />
          </div>
        </div>
      })}
    </>}
  </Panel>
}
