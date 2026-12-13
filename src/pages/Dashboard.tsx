import { useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import { ArrowDown, ArrowUpRight, ChevronLeft, ChevronRight, ClipboardList, Copy, FolderDown, Plus, Search, Trash2 } from 'lucide-react'
import type { ProductSummary, Project } from '../core/project'
import { engineFor } from '../core/engines/registry'
import { imagePattern } from '../core/schema'
import { Field, SelectField } from '../components/fields'
import { initialMeta, type Meta, type Ops } from '../operations/model'
import { phases, type Phase } from '../operations/status'
import { Alert, engineNames, Toggle, useAction } from '../operations/ui'
import type { EditorLocation } from './ProductEditor'

const date = new Intl.DateTimeFormat('zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const collator = new Intl.Collator('zh-CN', { numeric: true })
const pageSize = 12
const views = [['all','全部产品'],['recent','最近编辑'],['pending','待处理']] as const
const sorts = [['recent','最近更新'],['old','最早更新'],['name','产品名称']] as const
type View = typeof views[number][0]

export function initialBrowseState() {
  return { query:'', category:'', tag:'', series:'', engine:'', phase:'', sort:'recent', view:'all' as View, page:1, focusedId:'' }
}
type BrowseState = ReturnType<typeof initialBrowseState>
const productTitle = (product: ProductSummary) => product.info.name.trim() || '未命名产品'
const distinct = (items: string[]): [string,string][] => [...new Set(items.filter(Boolean))].sort(collator.compare).map(item => [item,item])

type Props = {
  products: Project[]; create: () => void; open: (id: string, location?: EditorLocation) => void;
  duplicate: (id: string) => void; remove: (id: string) => void; removeMany?: (ids: string[]) => Promise<void>; importConfig: (file: File) => void;
  ops: Ops; states: Map<string,Phase>; metadata: (ids:string[], transform:(previous:Meta)=>Meta) => Promise<void>;
  batchExport: (products:Project[], name:string) => Promise<void>; batchQA: (ids:string[]) => void;
  home: boolean; activity?: ReactNode; browse: BrowseState; setBrowse: Dispatch<SetStateAction<BrowseState>>
  loading?: 'loading' | 'failed'; opsLoading?: boolean; catalog?: ProductSummary[]; retryProducts: () => void
  themeCount?: number; templateCount?: number; openWorkspace?: (page: 'series' | 'themes' | 'templates') => void
}

export function Dashboard({ products, create, open, duplicate, remove, removeMany, importConfig, ops, metadata, states, batchExport, batchQA,
  home, activity, browse, setBrowse, loading, opsLoading, catalog, retryProducts, themeCount, templateCount, openWorkspace }: Props) {
  const [selected, setSelected] = useState<string[]>([])
  const [editId, setEditId] = useState('')
  const [draft, setDraft] = useState<Meta>(initialMeta)
  const action = useAction()
  const list = useRef<HTMLTableElement>(null)
  const detail = useRef<HTMLElement>(null)
  const opener = useRef<HTMLButtonElement | null>(null)
  const filter = <K extends keyof BrowseState>(key: K, value: BrowseState[K]) =>
    setBrowse(previous => ({ ...previous, [key]:value, page:1, focusedId:'' }))
  const phaseOf = (id: string) => states.get(id) ?? 'draft'
  const rows = loading ? catalog ?? [] : products
  const fullProducts = new Map(products.map(product => [product.id, product]))
  const seriesByProduct = new Map<string, string[]>()
  for (const entry of ops.series) for (const id of entry.productIds) {
    const names = seriesByProduct.get(id) ?? []
    names.push(entry.name)
    seriesByProduct.set(id, names)
  }
  const lastWeek = Date.now() - 7 * 86400000
  const search = browse.query.trim().toLocaleLowerCase()
  const tokens = search.split(/\s+/).filter(Boolean)
  const matches = rows.filter(product => {
    const meta = ops.metadata[product.id] ?? initialMeta()
    const phase = phaseOf(product.id)
    const info = fullProducts.get(product.id)?.info
    const searchable = [product.info.name, info?.subtitle ?? '', info?.description ?? '',
      meta.category, ...meta.tags, ...(seriesByProduct.get(product.id) ?? [])]
    return tokens.every(token => searchable.some(value => value.toLocaleLowerCase().includes(token))) &&
      (!browse.category || meta.category === browse.category) && (!browse.tag || meta.tags.includes(browse.tag)) &&
      (!browse.series || ops.series.some(series => series.id === browse.series && series.productIds.includes(product.id))) &&
      (!browse.engine || product.engineId === browse.engine) && ((loading && opsLoading) || !browse.phase || phase === browse.phase) &&
      (browse.view !== 'recent' || Date.parse(product.updatedAt) >= lastWeek) &&
      ((loading && opsLoading) || browse.view !== 'pending' || phase === 'pending' || phase === 'checked' || phase === 'producing')
  }).sort((a,b) => browse.sort === 'name' ? collator.compare(productTitle(a), productTitle(b)) :
    browse.sort === 'old' ? a.updatedAt.localeCompare(b.updatedAt) : b.updatedAt.localeCompare(a.updatedAt))
  const pageCount = Math.max(1, Math.ceil(matches.length / pageSize))
  const page = Math.min(browse.page, pageCount)
  const start = (page - 1) * pageSize
  const visible = matches.slice(start, start + pageSize)
  const active = visible.find(product => product.id === browse.focusedId)
  const focusRow = active ?? visible[0]
  const focused = focusRow && fullProducts.get(focusRow.id)
  const selection = products.filter(product => selected.includes(product.id))
  const showExtraFilters = !home || Boolean(browse.category || browse.tag || browse.series || browse.sort === 'name')
  const clear = () => setBrowse(initialBrowseState())
  const changePage = (next: number) => {
    setBrowse(previous => ({ ...previous, page:next, focusedId:'' }))
    list.current?.focus({ preventScroll:true })
    list.current?.scrollIntoView({ block:'start' })
  }
  function selectProduct(id: string, trigger: HTMLButtonElement) {
    setBrowse(previous => ({ ...previous, focusedId:id }))
    opener.current = trigger
    if (matchMedia('(max-width: 780px)').matches) requestAnimationFrame(() => {
      detail.current?.focus({ preventScroll:true })
      detail.current?.scrollIntoView({ block:'start' })
    })
  }
  return <main className="library">
    <div className="library-context">
      <div className="library-wrap">
        <header className="library-heading">
          <h1>{home ? '工作台' : '产品库'}</h1>
          <div className="button-row">
            <label className="btn file-label" aria-disabled={Boolean(loading)}><FolderDown size={16} aria-hidden="true" />导入 JSON<input aria-label="导入 JSON" type="file" disabled={Boolean(loading)} accept=".json,application/json" onChange={event => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file) importConfig(file)
            }} /></label>
            <button className="btn solid" type="button" disabled={Boolean(loading)} onClick={create}><Plus size={17} aria-hidden="true" />新建产品</button>
          </div>
        </header>
        {home && (
          <div className="library-stats" aria-label="工作台数据概览">
            <button type="button" className="library-stat-card" aria-label="显示全部产品" onClick={clear}>
              <span>产品</span>
              <strong>{!loading || catalog ? rows.length : '—'}</strong>
            </button>
            <button
              type="button"
              className="library-stat-card"
              aria-label="筛选已发布产品"
              onClick={() => filter('phase', browse.phase === 'published' ? '' : 'published')}
            >
              <span>已发布</span>
              <strong>{loading || opsLoading ? '—' : rows.filter(item => phaseOf(item.id) === 'published').length}</strong>
            </button>
            <button type="button" className="library-stat-card" aria-label="进入产品系列页" disabled={!openWorkspace} onClick={() => openWorkspace?.('series')}>
              <span>系列</span>
              <strong>{opsLoading ? '—' : ops.series.length}</strong>
            </button>
            <button type="button" className="library-stat-card" aria-label="进入视觉主题页" disabled={!openWorkspace} onClick={() => openWorkspace?.('themes')}>
              <span>主题</span>
              <strong>{themeCount ?? 12}</strong>
            </button>
            <button type="button" className="library-stat-card" aria-label="进入产品模板页" disabled={!openWorkspace} onClick={() => openWorkspace?.('templates')}>
              <span>模板</span>
              <strong>{templateCount ?? 13}</strong>
            </button>
          </div>
        )}
        <div className="library-search">
          <label className="search"><Search size={17} aria-hidden="true" /><input type="search" aria-label="搜索产品"
            placeholder="搜索产品名称、系列或标签" value={browse.query} onChange={event => filter('query', event.target.value)} /></label>
          <div className="library-select">
            <select aria-label="产品类型" value={browse.engine} onChange={event => filter('engine',event.target.value)}>
              <option value="">全部类型</option>{Object.entries(engineNames).map(([id,name]) => <option key={id} value={id}>{name}</option>)}
            </select></div>
          <div className="library-select">
            <select aria-label="发布状态" disabled={Boolean(loading && opsLoading)} value={browse.phase} onChange={event => filter('phase',event.target.value)}>
              <option value="">全部状态</option>{Object.entries(phases).map(([id,name]) => <option key={id} value={id}>{name}</option>)}
            </select></div>
        </div>
        {showExtraFilters && <div className="library-more-filters">
          <SelectField label="分类" value={browse.category} choices={[[ '', '所有分类' ], ...distinct(Object.values(ops.metadata).map(item => item.category))]} onChange={value => filter('category',value)} />
          <SelectField label="标签" value={browse.tag} choices={[[ '', '所有标签' ], ...distinct(Object.values(ops.metadata).flatMap(item => item.tags))]} onChange={value => filter('tag',value)} />
          <SelectField label="系列" value={browse.series} choices={[[ '', '所有系列' ], ...ops.series.map((item):[string,string] => [item.id,item.name])]} onChange={value => filter('series',value)} />
          <SelectField label="排序" value={browse.sort} choices={sorts.map(([id,name]) => [id,name])} onChange={value => filter('sort',value)} />
        </div>}
        <nav className="library-views" aria-label="产品视图">
          {views.map(([id,label]) => <button type="button" disabled={Boolean(loading && opsLoading) && id === 'pending'} aria-pressed={browse.view === id} key={id} onClick={() => filter('view',id)}>
            {label}{id === 'all' && (!loading || catalog) && <span>{rows.length}</span>}</button>)}
        </nav>
      </div>
    </div>
    <div className="library-wrap library-desk">
      <Alert message={action.message} />
      {loading && <div className="library-sync" role="status">{loading === 'loading' ?
        (catalog ? '正在同步产品详情和发布状态…' : '正在读取产品列表…') :
        <>产品详情读取失败。<button type="button" className="btn compact" onClick={retryProducts}>重试读取</button></>}</div>}
      {!home && !loading && products.length > 0 && <div className="ops-actions library-bulk">
        <Toggle label="选择当前筛选结果" checked={matches.length > 0 && matches.every(product => selected.includes(product.id))} onChange={on =>
          setSelected(current => on ? [...new Set([...current,...matches.map(product => product.id)])] :
            current.filter(id => !matches.some(product => product.id === id)))} />
        <p aria-live="polite">已选 {selection.length} 款</p>
        {!!selection.length && <>
          <button className="btn compact" onClick={() => setSelected([])}>清除选择</button>
          <button className="btn compact" onClick={() => batchQA(selection.map(item => item.id))}>批量运行 QA</button>
          <button className="btn compact" disabled={action.busy} onClick={() => void action.run(() => batchExport(selection,'批量买家文件'))}>批量下载 ZIP</button>
          {[true,false].map(archived => <button key={String(archived)} className="btn compact" disabled={action.busy} onClick={() => void action.run(async () => {
            await metadata(selection.map(item => item.id),previous => ({ ...previous, archived }))
            setSelected([])
            action.setMessage(archived ? '选中产品已归档。' : '选中产品已取消归档。')
          })}>{archived ? '批量归档' : '取消归档'}</button>)}
          {removeMany && <button className="btn compact danger" disabled={action.busy} onClick={() => {
            if (!window.confirm(`确定删除选中的 ${selection.length} 款产品？删除后不可恢复，并会从展示馆移除。`)) return
            void action.run(async () => {
              const ids = selection.map(item => item.id)
              await removeMany(ids)
              setSelected([])
              action.setMessage(`已删除 ${ids.length} 款产品。`)
            })
          }}><Trash2 size={14} aria-hidden="true" />批量删除</button>}
        </>}
      </div>}
      <div className="library-body">
        <div className="library-list-pane">
          <span aria-live="polite" className="workspace-visually-hidden">找到 {matches.length} 个产品</span>
          {matches.length ? <>
            <table className="library-table" aria-label="产品列表" tabIndex={-1} ref={list}>
              <thead><tr>
                {!home && !loading && <th scope="col" className="library-check"><span className="workspace-visually-hidden">批量选择</span></th>}
                <th scope="col">产品名称</th>
                <th scope="col" className="library-type">类型</th>
                <th scope="col" className="library-state">状态</th>
                <th scope="col" className="library-date" aria-sort={browse.sort === 'name' ? 'none' : browse.sort === 'recent' ? 'descending' : 'ascending'}>
                  <button type="button" onClick={() => filter('sort',browse.sort === 'recent' ? 'old' : 'recent')} aria-label="按更新时间排序">
                    最近更新 <ArrowDown size={14} className={browse.sort === 'old' ? 'sort-up' : undefined} aria-hidden="true" />
                  </button></th>
                <th scope="col" className="library-quick"><span className="workspace-visually-hidden">编辑</span></th>
              </tr></thead>
              <tbody>{visible.map(product => {
                const title = productTitle(product)
                const phase = phaseOf(product.id)
                return <tr key={product.id} data-selected={product.id === focusRow?.id && (active ? 'explicit' : 'default')}>
                  {!home && !loading && <td className="library-check"><input type="checkbox" aria-label={'选择 '+title} checked={selected.includes(product.id)}
                    onChange={event => setSelected(current => event.target.checked ? [...current,product.id] : current.filter(id => id !== product.id))} /></td>}
                  <th scope="row"><button type="button" className="library-product" aria-label={title} aria-description={engineNames[product.engineId]}
                    aria-pressed={loading ? undefined : product.id === focusRow?.id}
                    onClick={event => loading ? open(product.id) : selectProduct(product.id,event.currentTarget)}>{title}<small>{engineNames[product.engineId]}</small></button></th>
                  <td className="library-type">{engineNames[product.engineId]}</td>
                  <td>{opsLoading && loading === 'loading' ? <span className="muted">同步中…</span> : <span className="library-phase" data-phase={phase}>{phases[phase]}</span>}</td>
                  <td className="library-date"><time dateTime={product.updatedAt}>{date.format(new Date(product.updatedAt))}</time></td>
                  <td className="library-quick">
                    <div className="button-row">
                      <button className="icon-btn" type="button" title="打开编辑器" aria-label={'编辑 '+title} onClick={() => open(product.id)}>
                        <ArrowUpRight size={17} aria-hidden="true" /></button>
                      {!loading && <button className="icon-btn danger" type="button" title="删除产品" aria-label={'删除 '+title} onClick={() => {
                        if (window.confirm('确定删除「'+title+'」？删除后不可恢复，并会从展示馆移除。')) {
                          remove(product.id)
                          action.setMessage(`已删除「${title}」。`)
                        }
                      }}><Trash2 size={15} aria-hidden="true" /></button>}
                    </div>
                  </td>
                </tr>
              })}</tbody>
            </table>
            <footer className="library-pagination">
              <span>第 {start + 1}–{start + visible.length} 项，共 {matches.length} 项</span>
              {pageCount > 1 && <div className="button-row">
                <button type="button" className="btn compact" disabled={page <= 1} onClick={() => changePage(page - 1)}><ChevronLeft size={14} aria-hidden="true" />上一页</button>
                <button type="button" className="btn compact" disabled={page >= pageCount} onClick={() => changePage(page + 1)}>下一页<ChevronRight size={14} aria-hidden="true" /></button>
              </div>}
            </footer>
          </> : (!loading || catalog) && <div className="dash-empty"><ClipboardList size={25} aria-hidden="true" /><h2>{rows.length ? '没有找到匹配的产品' : '产品库还是空的'}</h2>
            {rows.length ? <button className="btn" type="button" onClick={clear}>{browse.query ? '清空搜索' : '清空筛选'}</button> :
              <button className="btn solid" type="button" disabled={Boolean(loading)} onClick={create}><Plus size={17} aria-hidden="true" />创建第一个产品</button>}</div>}
        </div>
        {focused && <aside className="library-detail" data-open={Boolean(active)} ref={detail} tabIndex={-1} aria-labelledby="library-active-title">
          <div className="library-detail-content" key={focused.id}>
            <button className="library-back btn compact" onClick={() => {
              const trigger = opener.current ?? list.current?.querySelector<HTMLButtonElement>('.library-product[aria-pressed=true]')
              trigger?.focus()
              setBrowse(previous => ({ ...previous, focusedId:'' }))
            }}><ChevronLeft size={14} aria-hidden="true" />返回列表</button>
            <header>
              <h2 id="library-active-title">{productTitle(focused)}</h2>
              <p>{engineNames[focused.engineId]} <span className="library-phase" data-phase={phaseOf(focused.id)}>{phases[phaseOf(focused.id)]}</span></p>
            </header>
            {imagePattern.test(focused.info.cover) && <img className="library-detail-cover" src={focused.info.cover} alt="" width={320} height={180} />}
            <div className="library-detail-actions">
              <button type="button" className="btn solid" onClick={() => open(focused.id)}>继续编辑</button>
              <button type="button" className="btn" onClick={() => open(focused.id,{ section:'info', preview:true })}>预览</button>
              {!loading && <button type="button" className="btn danger" onClick={() => {
                const name = productTitle(focused)
                if (window.confirm('确定删除「'+name+'」？删除后不可恢复，并会从展示馆移除。')) {
                  remove(focused.id)
                  action.setMessage(`已删除「${name}」。`)
                }
              }}><Trash2 size={15} aria-hidden="true" />删除</button>}
            </div>
            <div className="library-detail-links">
              <button type="button" onClick={() => batchQA([focused.id])}>前往 QA<ChevronRight size={16} aria-hidden="true" /></button>
              <button type="button" onClick={() => open(focused.id,{ section:'delivery' })}>版本与交付<ChevronRight size={16} aria-hidden="true" /></button>
            </div>
            {(focused.info.description || !home) && <div className="library-detail-info">
              <span>{engineFor(focused.engineId).summary(focused.config)}</span>
              {focused.info.description && <p>{focused.info.description}</p>}
              {!!seriesByProduct.get(focused.id)?.length && <p>系列 · {seriesByProduct.get(focused.id)?.join('、')}</p>}
              {Boolean(ops.metadata[focused.id]?.tags.length) && <p>标签 · {ops.metadata[focused.id].tags.join('、')}</p>}
            </div>}
            {!home && <div className="library-organize">
              <div className="button-row">
                <button className="btn compact" type="button" aria-expanded={editId === focused.id} onClick={() => {
                  setEditId(editId === focused.id ? '' : focused.id)
                  setDraft(ops.metadata[focused.id] ?? initialMeta())
                }}>整理产品</button>
                <button className="icon-btn" type="button" title="复制产品" aria-label={'复制 '+productTitle(focused)} onClick={() => duplicate(focused.id)}><Copy size={16} aria-hidden="true" /></button>
                <button className="icon-btn danger" type="button" title="删除产品" aria-label={'删除 '+productTitle(focused)} onClick={() => {
                  if (window.confirm('确定删除「'+productTitle(focused)+'」？')) remove(focused.id)
                }}><Trash2 size={16} aria-hidden="true" /></button>
              </div>
              {editId === focused.id && <div className="ops-stack">
                <Field label="产品分类" value={draft.category} onChange={category => setDraft({ ...draft,category })} />
                <Field label="产品标签（逗号分隔）" value={draft.tags.join(',')} onChange={value => setDraft({ ...draft,tags:value.split(/[,，]/) })} />
                <SelectField label="制作进度" value={draft.phase ?? 'draft'} choices={[[ 'draft','草稿' ],['producing','生产中'],['pending','待检查']]}
                  onChange={phase => setDraft({ ...draft,phase:phase as Meta['phase'] })} />
                <Toggle label="已归档" checked={draft.archived} onChange={archived => setDraft({ ...draft,archived })} />
                <button className="btn solid compact" disabled={action.busy} onClick={() => void action.run(async () => {
                  await metadata([focused.id],() => ({ ...draft,category:draft.category.trim(),tags:[...new Set(draft.tags.map(tag => tag.trim()).filter(Boolean))] }))
                  setEditId('')
                })}>保存整理</button>
              </div>}
            </div>}
          </div>
        </aside>}
      </div>
      {activity}
    </div>
  </main>
}
