import { useState } from 'react'
import { Link2, Plus, Trash2 } from 'lucide-react'
import { comparison, newNode, storyLabels, storyTypes, type StoryConfig, type StoryKind, type StoryNode, type StoryOption, type StoryRule } from '../../core/engines/story/schema'
import { exploreStory } from '../../core/engines/story/run'
import { Field, ImageField, NumberField, Panel, SelectField } from '../fields'
import { Graph, type Outlet } from './graph'

type Edit = (update: (config: StoryConfig) => StoryConfig) => void
type Props = { config: StoryConfig; edit: Edit; target?: string }

function Remove({ title, remove }: { title: string; remove: () => void }) {
  return <button type="button" className="icon-btn danger" title={title} aria-label={title} onClick={() => { if (window.confirm(`确定${title}？`)) remove() }}><Trash2 size={16} /></button>
}

function NodeProperties({ node, config, change, connect, remove, changeType }: {
  node: StoryNode; config: StoryConfig; change: (patch: Partial<StoryNode>) => void;
  connect?: (outlet: Outlet) => void; remove?: () => void; changeType?: (type: StoryKind) => void
}) {
  const destinations: [string, string][] = [['','请选择节点'], ...config.nodes.map((item): [string,string] => [item.id, item.name || item.id])]
  const link = (label: string, value: string, update: (next: string) => void, kind: Outlet['kind'], id?: string) =>
    <div className="link-field"><SelectField label={label} value={value} choices={destinations} onChange={update} />
      {connect && <button type="button" className="icon-btn" aria-label={`连线：${label}`} title="在画布上选择目标" onClick={() => connect({ node: node.id, kind, id })}><Link2 size={17} /></button>}
    </div>
  const option = (id: string, patch: Partial<StoryOption>) => change({ options: node.options.map(item => item.id === id ? { ...item, ...patch } : item) })
  const rule = (id: string, patch: Partial<StoryRule>) => change({ rules: node.rules.map(item => item.id === id ? { ...item, ...patch } : item) })
  return <section className="node-properties" id={node.id}>
    <div className="list-heading"><strong>{storyLabels[node.type]}节点</strong>{remove && <Remove title="删除节点" remove={remove} />}</div>
    <Field label="节点名称" value={node.name} onChange={name => change({ name })} />
    {changeType && <SelectField label="节点类型" value={node.type}
      choices={storyTypes.filter(type => type !== 'start' || !config.nodes.some(item => item.id !== node.id && item.type === 'start')).map(type => [type,storyLabels[type]])}
      onChange={value => changeType(value as StoryKind)} />}
    <span className="muted node-id">ID · {node.id}</span>
    <Field label={node.type === 'ending' ? '结局报告' : '剧情正文'} value={node.text} multi onChange={text => change({ text })} />
    <ImageField label="节点配图" value={node.image} onChange={image => change({ image })} />
    {node.type !== 'choice' && node.type !== 'ending' && link(node.type === 'condition' ? '默认去向' : '后续节点', node.next, next => change({ next }), 'next')}
    {node.type === 'choice' && <>
      <div className="list-heading"><strong>行动选项</strong><button type="button" className="btn compact" disabled={node.options.length >= 50}
        onClick={() => change({ options: [...node.options, { id: crypto.randomUUID(), label: '', description: '', next: '', changes: {} }] })}><Plus size={15} />新增行动</button></div>
      {node.options.map((item, index) => <section className="editor-item" key={item.id}>
        <div className="list-heading"><strong>行动 {index + 1}</strong><Remove title="删除行动" remove={() => change({ options: node.options.filter(entry => entry.id !== item.id) })} /></div>
        <Field label="行动名称" value={item.label} onChange={label => option(item.id, { label })} />
        <Field label="行动说明" value={item.description} onChange={description => option(item.id, { description })} />
        {link('行动去向', item.next, next => option(item.id, { next }), 'choice', item.id)}
        {config.variables.length > 0 && <div className="form-grid">
          {config.variables.map(variable => <NumberField key={variable.id} label={`${variable.name || variable.id}的变化值`}
            value={item.changes[variable.id] ?? 0} onChange={value => option(item.id, { changes: { ...item.changes, [variable.id]: value } })} />)}
        </div>}
      </section>)}
    </>}
    {node.type === 'condition' && <>
      <div className="list-heading"><strong>判断规则</strong><button type="button" className="btn compact" disabled={node.rules.length >= 50}
        onClick={() => change({ rules: [...node.rules, { id: crypto.randomUUID(), variable: config.variables[0]?.id ?? '', op: '>=', value: 0, next: '' }] })}><Plus size={15} />新增条件</button></div>
      <small className="muted">从上到下选择第一条命中的条件，否则使用默认去向。</small>
      {node.rules.map((item, index) => <section className="editor-item" key={item.id}>
        <div className="list-heading"><strong>条件 {index + 1}</strong><Remove title="删除条件" remove={() => change({ rules: node.rules.filter(entry => entry.id !== item.id) })} /></div>
        <SelectField label="状态变量" value={item.variable} choices={ [['','请选择变量'], ...config.variables.map((entry): [string,string] => [entry.id,entry.name || entry.id])] } onChange={variable => rule(item.id, { variable })} />
        <div className="form-grid">
          <SelectField label="比较符" value={item.op} choices={comparison.map(key => [key,key])} onChange={op => rule(item.id, { op: op as StoryRule['op'] })} />
          <NumberField label="比较值" value={item.value} onChange={value => rule(item.id, { value })} />
        </div>
        {link('命中去向', item.next, next => rule(item.id, { next }), 'condition', item.id)}
      </section>)}
    </>}
  </section>
}

function deleteNode(current: StoryConfig, id: string): StoryConfig {
  return { ...current, startId: current.startId === id ? '' : current.startId,
    nodes: current.nodes.filter(item => item.id !== id).map(item => ({
      ...item, next: item.next === id ? '' : item.next,
      options: item.options.map(option => option.next === id ? { ...option, next: '' } : option),
      rules: item.rules.map(rule => rule.next === id ? { ...rule, next: '' } : rule),
    })),
  }
}

export function StoryEditor({ config, edit, target, canvas }: Props & { canvas: boolean }) {
  const [selected, select] = useState(target || config.startId)
  const [chosenType, setType] = useState<StoryKind>('scene')
  const [outlet, setOutlet] = useState<Outlet>()
  const node = config.nodes.find(item => item.id === selected) ?? config.nodes[0]
  const hasStart = config.nodes.some(item => item.type === 'start')
  const type = chosenType === 'start' && hasStart ? 'scene' : chosenType
  const change = (id: string, patch: Partial<StoryNode>) => edit(current => ({ ...current, nodes: current.nodes.map(item => item.id === id ? { ...item, ...patch } : item) }))
  function add() {
    const item = newNode(type, config.nodes.length)
    edit(current => ({ ...current, nodes: [...current.nodes, item], startId: type === 'start' ? item.id : current.startId }))
    select(item.id)
    setOutlet(undefined)
  }
  function remove(id: string) {
    edit(current => deleteNode(current, id))
    if (outlet?.node === id) setOutlet(undefined)
  }
  function changeType(id: string, type: StoryKind) {
    edit(current => ({ ...current,
      startId: type === 'start' ? id : current.startId === id ? '' : current.startId,
      nodes: current.nodes.map(item => item.id === id ? { ...item, type } : item),
    }))
    setOutlet(undefined)
  }
  function connect(next: string) {
    if (!outlet) return
    const source = config.nodes.find(item => item.id === outlet.node)
    if (!source) return
    if (outlet.kind === 'next') change(source.id, { next })
    if (outlet.kind === 'choice') change(source.id, { options: source.options.map(item => item.id === outlet.id ? { ...item, next } : item) })
    if (outlet.kind === 'condition') change(source.id, { rules: source.rules.map(item => item.id === outlet.id ? { ...item, next } : item) })
    setOutlet(undefined)
  }
  return <div className={`story-studio ${canvas ? 'with-graph' : ''}`}>
    <aside className="story-node-list">
      <div className="story-add"><SelectField label="新增节点类型" value={type}
        choices={storyTypes.filter(kind => kind !== 'start' || !hasStart).map(kind => [kind, storyLabels[kind]])}
        onChange={value => setType(value as StoryKind)} />
        <button className="btn solid compact" type="button" disabled={config.nodes.length >= 300} onClick={add}><Plus size={16} />新增节点</button>
      </div>
      <nav aria-label="剧情节点">{config.nodes.map(item => <button type="button" key={item.id} aria-current={node?.id === item.id ? 'true' : undefined}
        onClick={() => outlet ? connect(item.id) : select(item.id)}>
        <small>{storyLabels[item.type]}</small><span>{item.name || item.id}</span>
      </button>)}</nav>
    </aside>
    {canvas && <Graph nodes={config.nodes} selected={node?.id} outlet={outlet} onSelect={select}
      onCancel={() => setOutlet(undefined)} onConnect={connect} onMove={(id, position) => change(id, position)} />}
    {node ? <NodeProperties key={node.id} node={node} config={config} change={patch => change(node.id, patch)} connect={canvas ? setOutlet : undefined}
      changeType={type => changeType(node.id, type)} remove={() => remove(node.id)} /> : <p className="empty-list">新增节点后即可编辑正文和出口。</p>}
  </div>
}

export function StoryVariables({ config, edit }: Props) {
  const change = (id: string, patch: Partial<StoryConfig['variables'][number]>) => edit(current => ({ ...current, variables: current.variables.map(item => item.id === id ? { ...item, ...patch } : item) }))
  function remove(id: string) {
    edit(current => ({ ...current, variables: current.variables.filter(item => item.id !== id), nodes: current.nodes.map(node => ({
      ...node, options: node.options.map(option => ({ ...option, changes: Object.fromEntries(Object.entries(option.changes).filter(([name]) => name !== id)) })),
      rules: node.rules.map(rule => rule.variable === id ? { ...rule, variable: '' } : rule),
    })) }))
  }
  return <Panel title="状态变量" description="为行动设置数值增减，再在条件节点中引用这些变量。">
    <div className="list-heading"><span>已定义 {config.variables.length} 项</span><button className="btn solid compact" type="button" disabled={config.variables.length >= 50} onClick={() =>
      edit(current => ({ ...current, variables: [...current.variables, { id: crypto.randomUUID(), name: '', initial: 0 }] }))}><Plus size={16} />新增变量</button></div>
    {config.variables.map(item => <section className="editor-item" id={item.id} key={item.id}>
      <div className="list-heading"><strong>{item.name || '未命名变量'}</strong><Remove title="删除变量及关联变化值" remove={() => remove(item.id)} /></div>
      <div className="form-grid"><Field label="变量名称" value={item.name} onChange={name => change(item.id, { name })} />
        <NumberField label="初始值" value={item.initial} onChange={initial => change(item.id, { initial })} /></div>
      <small className="muted">{item.id}</small>
    </section>)}
  </Panel>
}

export function StoryEndings({ config, edit }: Props) {
  const endings = config.nodes.filter(node => node.type === 'ending')
  return <Panel title="结局报告" description="修改结局标题、文本和配图。返回剧情流程可调整通往结局的连接。">
    <div className="list-heading"><span>共 {endings.length} 个结局</span><button className="btn compact solid" type="button" disabled={config.nodes.length >= 300} onClick={() =>
      edit(current => ({ ...current, nodes: [...current.nodes, newNode('ending', current.nodes.length)] }))}><Plus size={16} />新增结局</button></div>
    {endings.map(node => <NodeProperties key={node.id} config={config} node={node} remove={() => edit(current => deleteNode(current,node.id))} change={patch =>
      edit(current => ({ ...current, nodes: current.nodes.map(item => item.id === node.id ? { ...item, ...patch } : item) }))} />)}
  </Panel>
}

export function StorySimulation({ config }: { config: StoryConfig }) {
  const [exploration, setExploration] = useState<ReturnType<typeof exploreStory>>()
  const names = new Map(config.nodes.map(node => [node.id, node.name]))
  return <Panel title="剧情路径模拟" description="从真实初始状态遍历可选行动，给每个找到的结局列出一条到达路径。">
    <div className="button-row"><button type="button" className="btn" onClick={() => setExploration(exploreStory(config))}>模拟剧情路径</button></div>
    {exploration && <>
      <p>已找到 {exploration.endings.size} 个可达结局{exploration.complete ? '。' : '，已达到模拟上限。'}</p>
      <ol className="path-list">{[...exploration.endings].map(([id,state]) => <li key={id}>
        <strong>{names.get(id)}</strong><p>{state.path.map(key => names.get(key) ?? key).join(' → ')}</p>
        <small>{config.variables.map(variable => `${variable.name} ${state.values[variable.id]}`).join(' · ')}</small>
      </li>)}</ol>
    </>}
  </Panel>
}
