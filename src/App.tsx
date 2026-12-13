import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Check, ChevronRight, Download, Layers2, LayoutTemplate, Settings2 } from 'lucide-react'
import { createAnyProject, freshCopy, migrateQuiz, parseProject, type ProductSummary, type Project } from './core/project'
import { Dashboard, initialBrowseState } from './pages/Dashboard'
import { ProductEditor, type EditorLocation } from './pages/ProductEditor'
import { persistProducts, storedProducts } from './services/storage'
import { useLocalRecord } from './services/local-record'
import { availableThemes, initialThemes, libraryDefault, parseThemeLibrary } from './services/themes'
import { ThemeCenter } from './pages/ThemeCenter'
import { TemplateCenter } from './pages/TemplateCenter'
import { builtInTemplateCount, initialTemplates, newTemplate, parseTemplateLibrary } from './services/templates'
import { useApiProfiles } from './services/api-profiles'
import { loadServerModels, noServerModels } from './services/server-models'
import { agnesEndpoint } from './services/providers'
import { ConfigurationAssistant } from './pages/ConfigurationAssistant'
import { CreateProduct } from './pages/CreateProduct'
import { Settings } from './pages/Settings'
import { initialMeta, type Meta, type Release, type Snapshot, type Task, type TaskItem } from './operations/model'
import { taskState, amendSeries } from './operations/production'
import { useOpsStore } from './operations/use-ops-store'
import { useProduction } from './operations/use-production'
import { requireSaved } from './operations/ui'
import { downloadBlob, filename } from './core/export'
import { zipArchive } from './operations/zip'
import './operations/operations.css'
import { OptimizationPage } from './operations/OptimizationPage'
import { TaskModelSettings, useTaskModels } from './operations/task-models'
import { QualityPage } from './operations/QualityPage'
import { fingerprint, fullCheck, runQuality } from './operations/quality-lab'
import { DeliveryPanel } from './operations/DeliveryPanel'
import { deliver, snapshot } from './operations/delivery'
import { RecentActivity } from './operations/Overview'
import { useProductStates } from './operations/status'
import { BackupPanel } from './operations/BackupPanel'
import { hostedStorage, readProductCatalog, workspaceLogout } from './services/server-workspace'
import { quickListProducts } from './services/live-ops'
import { ServerStart } from './operations/ServerStart'

const BatchPage = lazy(() => import('./operations/BatchPage').then(module => ({ default:module.BatchPage })))
const SeriesPage = lazy(() => import('./operations/SeriesPage').then(module => ({ default:module.SeriesPage })))
const MarketingPage = lazy(() => import('./operations/MarketingPage').then(module => ({ default:module.MarketingPage })))
import { MetricsPage } from './operations/MetricsPage'
const FulfillmentPage = lazy(() => import('./operations/FulfillmentPage').then(module => ({ default:module.FulfillmentPage })))
const InspirationPage = lazy(() => import('./operations/InspirationPage').then(module => ({ default:module.InspirationPage })))

type SaveState = 'loading' | 'saved' | 'saving' | 'failed' | 'unavailable'
const workspaceGroups = [
  { entry: 'products', label: '产品', pages: [['products','产品管理'],['series','产品系列'],['templates','产品模板'],['themes','视觉主题']] },
  { entry: 'inspiration', label: '制作', pages: [['inspiration','灵感策划'],['batch','批量生产'],['assistant','AI 配置助手'],['optimization','局部优化']] },
  { entry: 'qa', label: '运营', pages: [['qa','QA 实验室'],['marketing','营销素材'],['metrics','经营数据'],['fulfillment','卡密与核销']] },
] as const
type Workspace = typeof workspaceGroups[number]['pages'][number][0] | 'overview' | 'settings' | 'create'

const restorableWorkspaces = new Set<string>(
  workspaceGroups.flatMap(group => group.pages.map(([id]) => id)),
)

function readInitialRoute(): { workspace: Workspace; activeId: string; section: string } {
  if (typeof window === 'undefined') return { workspace: 'overview', activeId: '', section: 'info' }
  if (window.location.hash === '#series-ai-planning') return { workspace: 'series', activeId: '', section: 'info' }
  const params = new URLSearchParams(window.location.search)
  const productId = params.get('product')?.trim() ?? ''
  const tab = params.get('tab')?.trim() || 'info'
  if (productId) return { workspace: 'products', activeId: productId, section: tab }
  const page = params.get('page')?.trim() ?? ''
  if (restorableWorkspaces.has(page)) return { workspace: page as Workspace, activeId: '', section: 'info' }
  return { workspace: 'overview', activeId: '', section: 'info' }
}

export function App() {
  return hostedStorage ? <ServerStart>{notice => <Factory initialNotice={notice} />}</ServerStart> : <Factory />
}

function Factory({ initialNotice = '' }: { initialNotice?:string }) {
  const initialRoute = useRef(readInitialRoute()).current
  const [products, setProducts] = useState<Project[]>([])
  const [saveState, setSaveState] = useState<SaveState>('loading')
  const [saveError, setSaveError] = useState('')
  const [catalog, setCatalog] = useState<ProductSummary[]>()
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [activeId, setActiveId] = useState(initialRoute.activeId)
  const [location, setLocation] = useState<EditorLocation>({ section: initialRoute.section })
  const [notice, setNotice] = useState(initialNotice)
  const [workspace, setWorkspace] = useState<Workspace>(initialRoute.workspace)
  const [browse, setBrowse] = useState(initialBrowseState)
  const [returnTo, setReturnTo] = useState<'overview' | 'products'>('products')
  const [serverModels, setServerModels] = useState(noServerModels)
  const { api, change: setApi, resolve } = useApiProfiles('text', serverModels.text)
  const taskModels = useTaskModels(api, resolve)
  const image = useApiProfiles('image', serverModels.image)
  const officialAgnes = (endpoint: string) => endpoint.trim().replace(/\/+$/, '') === agnesEndpoint
  const canReuse = api.provider === 'agnes' && image.api.provider === 'agnes' &&
    officialAgnes(api.endpoint) && officialAgnes(image.api.endpoint) && Boolean(api.key.trim()) && !image.api.key.trim()
  const imageModel = { ...image, reuseAgnesKey: canReuse ? () => image.change({ ...image.api, key: api.key }) : undefined }
  const [templateId, setTemplateId] = useState('')
  const themes = useLocalRecord('theme-library', initialThemes, parseThemeLibrary)
  const templates = useLocalRecord('template-library', initialTemplates, parseTemplateLibrary)
  const ops = useOpsStore()
  const productStates = useProductStates(products, ops.value, catalog)
  const themeChoices = availableThemes(themes.value)
  const production = useProduction(ops, taskModels.forTask('production'), themeChoices)
  const [seriesForPlan, setSeriesForPlan] = useState('')
  const [focusedSeries,setFocusedSeries] = useState('')
  const [focusedTask,setFocusedTask] = useState('')
  const [qaSelection, setQASelection] = useState<string[]>([])
  const [marketingId,setMarketingId] = useState('')
  const [optimization,setOptimization] = useState({ id:'', findings:'' })
  const [inspections, setInspections] = useState(0)
  const latest = useRef<Project[]>([])
  const revision = useRef(0)
  useEffect(() => {
    const show = (event:Event) => setNotice((event as CustomEvent<string>).detail)
    window.addEventListener('workspace-conflict',show)
    return () => window.removeEventListener('workspace-conflict',show)
  },[])
  useEffect(() => {
    const request = new AbortController()
    loadServerModels(request.signal).then(models => {
      if (!request.signal.aborted) setServerModels(models)
    }).catch(() => {})
    return () => request.abort()
  }, [])
  useEffect(() => {
    const dirty = saveState === 'saving' || saveState === 'failed' || ops.status === 'saving' || ops.status === 'failed'
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [saveState, ops.status])
  useEffect(() => {
    if (activeId && ops.status === 'saved') void ops.ensureProduct?.(activeId)
  }, [activeId, ops.status])
  useEffect(() => {
    const request = new AbortController()
    if (hostedStorage) {
      void readProductCatalog(request.signal, loadAttempt > 0).then(items => {
        if (!request.signal.aborted) setCatalog(items)
      }).catch(() => {})
    }
    storedProducts(request.signal, loadAttempt > 0).then(async stored => {
      const initial = stored ?? (hostedStorage ? [] : [migrateQuiz({ ...(await import('./data/demo')).sampleProduct(), updatedAt: new Date().toISOString() })])
      if (!stored && !hostedStorage) await persistProducts(initial)
      if (!request.signal.aborted) { latest.current = initial; setProducts(initial); setSaveError(''); setSaveState('saved') }
    }).catch(() => { if (!request.signal.aborted) setSaveState('unavailable') })
    return () => request.abort()
  }, [loadAttempt])

  const productsReady = saveState !== 'loading' && saveState !== 'unavailable'
  useEffect(() => {
    if (productsReady && activeId && !templateId && !products.some(item => item.id === activeId)) {
      setActiveId('')
      setLocation({ section: 'info' })
    }
  }, [productsReady, activeId, templateId, products])
  useEffect(() => {
    if (typeof window === 'undefined') return
    const params = new URLSearchParams(window.location.search)
    params.delete('page')
    params.delete('product')
    params.delete('tab')
    if (activeId && !templateId) {
      params.set('product', activeId)
      if (location.section && location.section !== 'info') params.set('tab', location.section)
    } else if (!templateId && restorableWorkspaces.has(workspace)) {
      params.set('page', workspace)
    }
    const query = params.toString()
    const next = `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`
    const current = `${window.location.pathname}${window.location.search}${window.location.hash}`
    if (next !== current) window.history.replaceState(null, '', next)
  }, [workspace, activeId, templateId, location.section])
  function retryProducts() {
    setSaveState('loading')
    setSaveError('')
    setLoadAttempt(attempt => attempt + 1)
  }

  function commit(next: Project[]) {
    latest.current = next
    setProducts(next)
    setSaveError('')
    setSaveState('saving')
    const ownRevision = ++revision.current
    return persistProducts(next).then(() => {
      if (ownRevision === revision.current) { setSaveError(''); setSaveState('saved') }
      return true
    }, error => {
      if (ownRevision === revision.current) {
        setSaveError(error instanceof Error ? error.message : '保存产品修改失败，请重试。')
        setSaveState('failed')
      }
      return false
    })
  }

  async function adopt(task: Task, item: TaskItem) {
    const live = ops.read().tasks.find(entry => entry.id === task.id)
    const candidate = live?.items.find(entry => entry.id === item.id)
    if (!live || live.state === 'cancelled' || candidate?.state !== 'review' || !candidate.draft) throw new Error('草稿状态已变化，请重新查看。')
    const draft = candidate.draft
    const prior = latest.current.find(product => product.id === item.id)
    if (prior && JSON.stringify(prior) !== JSON.stringify(draft)) throw new Error('产品库已有同 ID 的产品，未覆盖。')
    requireSaved(await commit(prior ? latest.current : [...latest.current,draft]), '保存产品入库失败，请重试。')
    requireSaved(await ops.update(state => ({
      ...state,
      tasks:state.tasks.map(entry => {
        if (entry.id !== task.id) return entry
        const items = entry.items.map(target => target.id === item.id ? { ...target, draft:undefined, state:'done' as const } : target)
        const state = ['generating','paused','cancelled'].includes(entry.state) ? entry.state : taskState(items)
        return { ...entry, state, items }
      }),
      series:state.series.map(series => series.id !== live.seriesId || series.productIds.includes(item.id) ? series :
        amendSeries(series, { productIds:[...series.productIds,item.id] }, '生产草稿加入系列')),
    })), ops.lastError)
  }

  function batchQA(ids: string[]) { go('qa'); setQASelection(ids) }
  async function metadata(ids:string[],change:(previous:Meta)=>Meta) {
    requireSaved(await ops.update(state => {
      const metadata = { ...state.metadata }
      for (const id of ids) metadata[id] = change(Object.hasOwn(metadata,id) ? metadata[id] : initialMeta())
      return { ...state,metadata }
    }), ops.lastError)
  }
  async function inspect(product: Project) {
    setInspections(count => count + 1)
    try {
      const report = await runQuality(product)
      requireSaved(await ops.update(state => ({ ...state,reports:[...state.reports,report] })), ops.lastError)
      return report
    } finally { setInspections(count => count - 1) }
  }
  async function prepareDelivery(product: Project,kind:Release['kind'],existing?:Snapshot) {
    const signature = await fingerprint(product)
    const last = ops.read().reports.filter(report => report.productId === product.id && report.projectFingerprint === signature).at(-1)
    const report = last && fullCheck(last) ? last : await inspect(product)
    if (!fullCheck(report)) {
      const findings = report.checks.filter(check => check.status === 'error').map(check => check.details)
      throw new Error(product.info.name + ' 未通过 QA，请打开 QA 实验室查看。\n' + findings.join('\n'))
    }
    if (kind === 'package') await ops.ensureProduct?.(product.id)
    const version = existing ?? snapshot(product,'','正式导出')
    const artifact = await deliver(version,report,kind,ops.read().marketing[product.id])
    if (!existing && latest.current.find(item => item.id === product.id) !== product) throw new Error('产品在导出检查期间已变化，请检查最新配置再导出。')
    return { ...artifact,version,isNew:!existing,source:product }
  }
  async function saveDeliveries(entries: Awaited<ReturnType<typeof prepareDelivery>>[]) {
    requireSaved(await ops.update(state => ({ ...state,versions:[...state.versions,...entries.filter(item => item.isNew).map(item => item.version)],
      releases:[...state.releases,...entries.map(item => item.record)] })), ops.lastError)
    const selected = new Map(entries.filter(entry => entry.isNew).map(entry => [entry.record.productId,entry.source]))
    const next = latest.current.map(product => {
      const published = selected.get(product.id)
      return published === product && product.status !== 'exported' ? { ...product,status:'exported' as const } : product
    })
    if (next.some((item,i) => item !== latest.current[i])) void commit(next)
    let autoListed = false
    if (hostedStorage) {
      const ids = [...new Set(entries.map(entry => entry.record.productId))]
      try {
        const res = await quickListProducts(ids)
        autoListed = res.newlyListedIds.length > 0
      } catch {
        // 同步上架失败不阻断 HTML 下载，可在「经营数据与远程运营」手动一键上架
      }
    }
    return { autoListed }
  }
  async function publish(product: Project,kind:Release['kind'],existing?:Snapshot): Promise<{ blob: Blob; filename: string; bytes: number; autoListed?: boolean }> {
    const item = await prepareDelivery(product,kind,existing)
    let autoListed = false
    try {
      const res = await saveDeliveries([item])
      autoListed = res.autoListed
    } catch (error) {
      downloadBlob(item.blob,item.record.filename)
      throw new Error('文件已为您下载到本地，但同步导出记录到服务器失败：' + (error instanceof Error ? error.message : String(error)))
    }
    downloadBlob(item.blob,item.record.filename)
    return { blob: item.blob, filename: item.record.filename, bytes: item.record.bytes, autoListed }
  }
  async function batchExport(projects: Project[], name: string) {
    if (!projects.length) return
    const entries = []
    for (const project of projects) entries.push(await prepareDelivery(project,'html'))
    if (projects.some(product => latest.current.find(item => item.id === product.id) !== product)) throw new Error('产品在批量检查期间已变化，请重试。')
    const archive = zipArchive(entries.map((item,index) => ({ name:(index+1) + '-' + item.record.filename,content:item.record.html })))
    try {
      await saveDeliveries(entries)
    } catch (error) {
      downloadBlob(archive,filename(name,'zip'))
      throw new Error('ZIP 文件已下载到本地，但同步导出记录到服务器失败：' + (error instanceof Error ? error.message : String(error)))
    }
    downloadBlob(archive,filename(name,'zip'))
  }
  async function restore(before:Project,after:Project) {
    await ops.ensureProduct?.(before.id)
    const assertCurrent = () => {
      if (latest.current.find(item => item.id === before.id) !== before || after.id !== before.id) throw new Error('产品已变化，请重新打开。')
    }
    assertCurrent()
    const saved = snapshot(before,'恢复前快照','手动恢复历史版本前保存')
    requireSaved(await ops.update(state => ({ ...state,versions:[...state.versions,saved] })), ops.lastError)
    assertCurrent()
    requireSaved(await commit(latest.current.map(item => item.id === before.id ? after : item)), saveError || '恢复产品版本失败，请重试。')
  }

  function open(id: string, target: EditorLocation = { section: 'info' }) {
    window.scrollTo(0,0)
    setNotice('')
    setTemplateId('')
    setReturnTo(workspace === 'overview' ? 'overview' : 'products')
    clearPlanningAnchor()
    setWorkspace('products')
    setLocation(target)
    setActiveId(id)
  }

  function add(product: Project) {
    commit([...latest.current, product])
    open(product.id)
  }

  async function importConfig(file: File) {
    setNotice('')
    try {
      const original = parseProject(JSON.parse(await file.text()))
      add(latest.current.some(product => product.id === original.id) ? freshCopy(original) : original)
    } catch (error) {
      setNotice(error instanceof SyntaxError ? '文件不是有效的 JSON。' : error instanceof Error ? error.message : '读取文件失败。')
    }
  }

  const template = templates.value.find(item => item.id === templateId)
  const product = template?.project ?? products.find(item => item.id === activeId)
  function edit(update: (current: Project) => Project) {
    const edited = (project: Project): Project => {
      const next = update(project)
      return next === project ? project : { ...next, status: 'draft', updatedAt: new Date().toISOString() }
    }
    if (template) templates.update(items => items.map(item => item.id === template.id ? { ...item, project: edited(item.project) } : item))
    else {
      const next = latest.current.map(item => item.id === activeId ? edited(item) : item)
      if (next.some((item, index) => item !== latest.current[index])) commit(next)
    }
  }
  function go(page: Workspace) {
    window.scrollTo(0,0)
    if (page !== 'series') clearPlanningAnchor()
    setTemplateId('')
    setActiveId('')
    setNotice('')
    setSeriesForPlan('')
    setFocusedSeries('')
    setFocusedTask('')
    setQASelection([])
    setMarketingId('')
    setOptimization({ id:'',findings:'' })
    setWorkspace(page)
  }
  function accept(project: Project, target?: Project) {
    if (!target) { add(freshCopy(project)); return }
    const current = latest.current.find(item => item.id === target.id)
    if (current !== target) throw new Error('目标产品已变化，请重新核对并校验后再写入。')
    commit(latest.current.map(item => item.id === target.id ? { ...project, updatedAt: new Date().toISOString(), status: 'draft' } : item))
    open(target.id)
  }
  const currentGroup = workspaceGroups.find(group => group.pages.some(([id]) => id === workspace))
    ?? (workspace === 'create' ? workspaceGroups[0] : undefined)
  const waitingForProducts = !productsReady && !template && (activeId || !['settings','inspiration','series','themes','metrics'].includes(workspace))
  const browsingCatalog = !activeId && (workspace === 'overview' || workspace === 'products')
  return <>
    <header className={`app-header${product ? ' app-header-editor' : ''}`}>
      <button className="app-brand" type="button" onClick={() => go('overview')}>
        <span className="brand-mark"><Layers2 size={18} strokeWidth={1.8} /></span><strong>数字产品工厂 <span>V3</span></strong>
      </button>
      {!product && <nav className="workspace-nav" aria-label="主导航">
        <button type="button" aria-current={workspace === 'overview' ? 'page' : undefined} onClick={() => go('overview')}>工作台</button>
        {workspaceGroups.map(group => <button type="button" key={group.entry}
          aria-current={group === currentGroup ? 'true' : undefined} onClick={() => go(group.entry)}>{group.label}</button>)}
        <button type="button" aria-current={workspace === 'settings' ? 'page' : undefined} onClick={() => go('settings')}><Settings2 size={15} />设置</button>
      </nav>}
      {product && <div className="breadcrumb"><ChevronRight size={15} aria-hidden="true" /><button type="button" onClick={() => go(template ? 'templates' : returnTo)}>{template ? '产品模板' : returnTo === 'overview' ? '返回工作台' : '产品库'}</button><ChevronRight size={15} aria-hidden="true" /><span>{product.info.name || '未命名产品'}</span></div>}
      <div className={`app-actions${product ? '' : ' app-actions-global'}`}>
        {!template && <span className={`save-status ${saveState}`} role="status">
          {saveState === 'saved' ? <><Check size={16} />{hostedStorage ? '已保存到服务器' : '仅限当前预览'}</> : saveState === 'saving' ? '正在保存…' :
            saveState === 'failed' ? <button type="button" onClick={() => commit(latest.current)}>保存失败，重试</button> :
            saveState === 'loading' ? '同步产品详情…' : <button type="button" onClick={retryProducts}>产品详情读取失败，重试</button>}
        </span>}
        {template && <span className="save-status" role="status">{templates.status === 'saved' ? '模板已保存' : templates.status === 'failed' ?
          <button className="btn compact" type="button" onClick={() => templates.update(items => items)}>模板保存失败，重试</button> : '正在保存模板…'}</span>}
        {product && !template && <button className="btn compact" type="button" disabled={saveState === 'loading' || saveState === 'saving'}
          onClick={() => void commit(latest.current).then(ok => { if (ok) setNotice('已保存当前修改。') })}>立即保存</button>}
        {product && !template && <button className="btn compact save-template" type="button" disabled={templates.status === 'loading' || templates.status === 'unavailable'} onClick={() => {
          const record = newTemplate(product)
          templates.update(items => [...items, record])
          setNotice('已保存到产品模板。')
        }} aria-label="保存为模板" title="保存为模板"><LayoutTemplate size={16} /><span>保存为模板</span></button>}
        {product && <button className="btn compact solid" type="button" onClick={() => setLocation({ section: 'export' })}><Download size={16} />前往导出</button>}
      </div>
    </header>
    {!product && currentGroup && <nav className="workspace-subnav" aria-label="工作区">
      {currentGroup.pages.map(([id,label]) => <button type="button" key={id}
        aria-current={workspace === id ? 'page' : undefined} onClick={() => go(id)}>{label}</button>)}
    </nav>}
    {notice && <div className={`notice-banner ${notice.startsWith('已保存') ? 'notice-success' : ''}`} role="alert">{notice}<button type="button" className="btn compact" onClick={() => setNotice('')}>关闭</button></div>}
    {saveState === 'failed' && <div className="notice-banner" role="alert">产品修改尚未保存到服务器{saveError ? `（${saveError}）` : ''}。请勿关闭页面。<button type="button" className="btn compact" onClick={() => void commit(latest.current)}>立即重试保存</button></div>}
    {ops.status === 'failed' && <div className="notice-banner" role="alert">运营数据保存失败{ops.lastError ? `：${ops.lastError}` : '。请检查存储空间，再重试原操作。'}</div>}
    {ops.status === 'unavailable' && <div className="notice-banner" role="alert">无法读取运营数据。现有记录仍保留在存储中。<button type="button" className="btn compact" onClick={ops.retry}>重试读取</button></div>}
    <Suspense fallback={<main className="dash-empty" role="status">正在打开工作区…</main>}>
    {waitingForProducts && !browsingCatalog ? <main className="ops-main">
      <h1>{catalog?.find(item => item.id === activeId)?.info.name || '产品详情'}</h1>
      {activeId && <button className="btn compact" type="button" onClick={() => go(returnTo)}>返回产品列表</button>}
      {saveState === 'loading' ? <p className="ops-muted" role="status">正在同步产品详情和图片…</p> :
        <div className="ops-actions"><p role="alert">服务器产品详情读取失败。</p><button className="btn" type="button" onClick={retryProducts}>重试读取</button></div>}
    </main> :
      product ? <ProductEditor key={product.id} product={product} edit={edit} location={location} navigate={setLocation} themes={availableThemes(themes.value)}
        onExport={template ? undefined : () => publish(product,'html')} imageModel={imageModel} textApi={taskModels.forTask('planning')}
        delivery={template ? undefined : <DeliveryPanel product={product} ops={ops} publish={publish} restore={restore}
          marketing={() => { go('marketing');setMarketingId(product.id) }} qa={() => batchQA([product.id])} />} /> :
      workspace === 'themes' ? <ThemeCenter library={themes.value} update={themes.update} status={themes.status} /> :
      workspace === 'templates' ? <TemplateCenter custom={templates.value} update={templates.update} status={templates.status}
        create={source => add(freshCopy(source))} editTemplate={id => { setLocation({ section: 'info' }); setTemplateId(id) }} /> :
      workspace === 'assistant' ? <><div className="ops-assistant-entry">
        <button className="btn" onClick={() => go('batch')}>策划多款产品</button>
        <button className="btn" onClick={() => go('optimization')}>局部优化</button>
      </div><ConfigurationAssistant projects={products} themes={themeChoices}
        defaultTheme={libraryDefault(themes.value)} api={taskModels.forTask('production')} settings={() => go('settings')} accept={accept} /></> :
      workspace === 'optimization' ? <OptimizationPage projects={products} api={taskModels.forTask('optimization')}
        accept={accept} full={() => go('assistant')} initialId={optimization.id} findings={optimization.findings} /> :
      workspace === 'qa' ? <QualityPage ops={ops} products={products} themes={themeChoices} open={open} initial={qaSelection}
        inspect={inspect} ai={(id,findings) => { go('optimization');setOptimization({ id,findings }) }} /> :
      workspace === 'marketing' ? <MarketingPage ops={ops} products={products} themes={themeChoices} open={open}
        initial={marketingId} api={taskModels.forTask('marketing')} imageApi={imageModel.api} settings={() => go('settings')} /> :
      workspace === 'metrics' ? <MetricsPage ops={ops} products={productsReady ? products : (catalog ?? [])} themes={themeChoices} open={open}
        remove={productsReady ? async id => {
          const ok = await commit(latest.current.filter(item => item.id !== id))
          if (!ok) throw new Error(saveError || '删除产品失败，请重试。')
        } : undefined} /> :
      workspace === 'fulfillment' ? <FulfillmentPage /> :
      workspace === 'settings' ? <Settings api={api} change={setApi} imageModel={imageModel}
        reloadModels={async () => { setServerModels(await loadServerModels(AbortSignal.timeout(10000))) }}>
        <TaskModelSettings models={taskModels} /><BackupPanel busy={Boolean(production.activeId || inspections) ||
          [saveState,ops.status,themes.status,templates.status].some(status => status === 'loading' || status === 'saving')} />
        {hostedStorage && <div><button className="btn" type="button" onClick={() => {
          if ([saveState,ops.status,themes.status,templates.status].includes('saving')) { setNotice('还有正在保存的更改，请稍后退出。');return }
          void workspaceLogout().catch(error => setNotice(error.message))
        }}>退出登录</button></div>}
      </Settings> :
      workspace === 'inspiration' ? <InspirationPage ops={ops} products={products} themes={themeChoices} open={open}
        api={taskModels.forTask('planning')} settings={() => go('settings')}
        openSeries={id => { go('series');setFocusedSeries(id) }}
        openTask={id => { go('batch');setFocusedTask(id) }} /> :
      workspace === 'series' ? ops.status === 'loading' ? <main className="ops-main"><h1>产品系列</h1><p role="status">正在读取系列…</p></main> :
        <SeriesPage ops={ops} products={productsReady ? products : catalog} themes={themeChoices} open={open} batchQA={ids => void batchQA(ids)}
        batchExport={productsReady ? (ids,name) => batchExport(products.filter(item => ids.includes(item.id)),name) : undefined}
        initialId={focusedSeries || (window.location.hash === '#series-ai-planning' && ops.value.series.length === 1 ? ops.value.series[0].id : undefined)}
        planningApi={taskModels.forTask('planning')} openTask={id => { go('batch');setFocusedTask(id) }} settings={() => go('settings')}
        plan={id => { go('batch'); setSeriesForPlan(id) }} /> :
      workspace === 'batch' ? <BatchPage ops={ops} products={products} themes={themeChoices} open={open} planningApi={taskModels.forTask('planning')} production={production}
        initialSeries={seriesForPlan} initialTask={focusedTask} adopt={adopt} batchQA={ids => void batchQA(ids)} batchExport={batchExport} /> :
      workspace === 'create' ? <CreateProduct create={engine => add(createAnyProject(engine, libraryDefault(themes.value)))}
        templates={() => go('templates')} themes={availableThemes(themes.value)} api={api} changeApi={setApi}
        addDraft={project => add(freshCopy(project))} /> :
      <Dashboard products={products} create={() => go('create')} open={open} ops={ops.value} states={productStates} metadata={metadata}
        browse={browse} setBrowse={setBrowse} batchExport={batchExport} batchQA={batchQA} home={workspace === 'overview'}
        loading={productsReady ? undefined : saveState === 'unavailable' ? 'failed' : 'loading'}
        opsLoading={ops.status === 'loading'}
        themeCount={themeChoices.length}
        templateCount={builtInTemplateCount + templates.value.length}
        openWorkspace={target => go(target)}
        catalog={catalog} retryProducts={retryProducts}
        activity={workspace === 'overview' && <RecentActivity products={products} ops={ops.value}
          openRelease={id => open(id, { section: 'delivery' })} openReport={id => batchQA([id])}
          openTask={id => { go('batch');setFocusedTask(id) }} />} duplicate={id => {
        const original = latest.current.find(item => item.id === id)
        if (original) add(freshCopy(original, original.info.name + '（副本）'))
      }} remove={id => void commit(latest.current.filter(item => item.id !== id))}
        removeMany={async ids => {
          const drop = new Set(ids)
          const ok = await commit(latest.current.filter(item => !drop.has(item.id)))
          if (!ok) throw new Error(saveError || '批量删除失败，请重试。')
        }} importConfig={importConfig} />}
    </Suspense>
  </>
}

function clearPlanningAnchor() {
  if (window.location.hash === '#series-ai-planning') window.history.replaceState(null,'',window.location.pathname + window.location.search)
}
