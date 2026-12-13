import { useRef, useState, type PointerEvent as ReactPointer } from 'react'
import { Grip, Link2, Maximize2, Minus, Plus } from 'lucide-react'
import { edges } from '../../core/engines/story/run'
import { storyLabels, type StoryNode } from '../../core/engines/story/schema'

type Point = { x: number; y: number }
export type Outlet = { node: string; kind: 'next' | 'choice' | 'condition'; id?: string }
type Drag = { start: Point; origin: Point; id?: string; now: Point }
const width = 172
const height = 61

export function Graph({ nodes, selected, outlet, onSelect, onConnect, onMove, onCancel }: {
  nodes: StoryNode[]; selected?: string; outlet?: Outlet; onSelect: (id: string) => void
  onConnect: (id: string) => void; onMove: (id: string, point: Point) => void; onCancel: () => void
}) {
  const [scale, setScale] = useState(0.88)
  const [pan, setPan] = useState<Point>({ x: 14, y: 22 })
  const [draft, setDraft] = useState<Drag>()
  const active = useRef<Drag>()
  const viewport = useRef<HTMLDivElement>(null)
  const point = (event: ReactPointer): Point => ({ x: event.clientX, y: event.clientY })
  const begin = (event: ReactPointer<HTMLElement>, origin: Point, id?: string) => {
    if (event.button !== 0) return
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    active.current = { start: point(event), origin, id, now: origin }
    setDraft(active.current)
  }
  const move = (event: ReactPointer) => {
    const current = active.current
    if (!current) return
    const divisor = current.id ? scale : 1
    current.now = { x: current.origin.x + (event.clientX - current.start.x) / divisor,
      y: current.origin.y + (event.clientY - current.start.y) / divisor }
    setDraft({ ...current })
  }
  function finish(commit: boolean) {
    const current = active.current
    if (commit && current) {
      if (current.id) onMove(current.id, { x: Math.max(-10000, Math.min(10000, Math.round(current.now.x))), y: Math.max(-10000, Math.min(10000, Math.round(current.now.y))) })
      else setPan(current.now)
    }
    setDraft(undefined)
    active.current = undefined
  }
  function fit() {
    const box = viewport.current?.getBoundingClientRect()
    if (!box || !nodes.length) { setPan({ x: 14, y: 22 }); setScale(.88); return }
    const minX = Math.min(...nodes.map(node => node.x))
    const minY = Math.min(...nodes.map(node => node.y))
    const maxX = Math.max(...nodes.map(node => node.x)) + width
    const maxY = Math.max(...nodes.map(node => node.y)) + height
    const zoom = Math.max(.12, Math.min(1.25, (box.width - 48) / (maxX - minX), (box.height - 60) / (maxY - minY)))
    setScale(zoom)
    setPan({ x: 24 - minX * zoom, y: 30 - minY * zoom })
  }
  const offset = draft && !draft.id ? draft.now : pan
  const positions = new Map(nodes.map(node => [node.id, draft?.id === node.id ? draft.now : node]))
  const zoom = (delta: number) => setScale(value => Math.max(.12, Math.min(1.8, value + delta)))
  return <section className="graph" aria-label="剧情画布">
    <header className="graph-bar"><strong>剧情画布</strong><div className="row-buttons">
      <button type="button" className="icon-btn" aria-label="缩小画布" onClick={() => zoom(-.14)}><Minus size={17} /></button>
      <span className="muted">{Math.round(scale * 100)}%</span>
      <button type="button" className="icon-btn" aria-label="放大画布" onClick={() => zoom(.14)}><Plus size={17} /></button>
      <button type="button" className="icon-btn" aria-label="适配全部节点" onClick={fit}><Maximize2 size={16} /></button>
    </div></header>
    {outlet && <div className="connect-banner"><Link2 size={16} />请选择连线目标节点 <button type="button" className="btn compact" onClick={onCancel}>取消</button></div>}
    <div className="graph-viewport" ref={viewport} onPointerDown={event => {
      if ((event.target as Element).closest('.graph-node')) return
      begin(event, pan)
    }} onPointerMove={move} onPointerUp={() => finish(true)} onPointerCancel={() => finish(false)}>
      <div className="graph-world" style={{ transform: `translate(${offset.x}px,${offset.y}px) scale(${scale})` }}>
        <svg aria-hidden="true" className="graph-edges">
          <defs><marker id="graph-tip" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M 0 0 L 10 5 L 0 10 z" fill="context-stroke" /></marker></defs>
          {nodes.flatMap(node => edges(node).map((id, index) => {
            const from = positions.get(node.id)!
            const to = positions.get(id)
            if (!to) return null
            const x1 = from.x + width
            const y1 = from.y + height / 2 + index * 5
            const x2 = to.x - 5
            const y2 = to.y + height / 2
            const bend = Math.max(40, Math.abs(x2 - x1) / 2)
            return <path key={node.id + ':' + index} className={selected === node.id ? 'graph-link active' : 'graph-link'}
              d={`M${x1},${y1} C${x1+bend},${y1} ${x2-bend},${y2} ${x2},${y2}`} markerEnd="url(#graph-tip)" />
          }))}
        </svg>
        {nodes.map(node => {
          const position = positions.get(node.id)!
          return <div key={node.id} style={{ left: position.x, top: position.y, width, height }} className="graph-node"
            data-kind={node.type} data-selected={selected === node.id}>
            <span className="graph-grip" title="拖动节点" aria-label={`拖动 ${node.name}`} onPointerDown={event => begin(event, node, node.id)}><Grip size={16} /></span>
            <button type="button" className="graph-name" aria-pressed={selected === node.id} onClick={() => outlet ? onConnect(node.id) : onSelect(node.id)}>
              <small>{storyLabels[node.type]}</small><strong>{node.name || '未命名节点'}</strong>
            </button>
          </div>
        })}
      </div>
      {!nodes.length && <p className="graph-empty">新增一个节点开始编排。</p>}
    </div>
  </section>
}
