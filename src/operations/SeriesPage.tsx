import { useState } from 'react'
import { Field, ImageField, Panel, SelectField } from '../components/fields'
import type { ProductSummary } from '../core/project'
import { amendSeries, newSeries } from './production'
import type { Series } from './model'
import { Alert, engineNames, OpsMain, requireSaved, themeChoices, Toggle, useAction } from './ui'
import type { OpsPage } from './workspace'
import type { ApiSettings } from '../services/completion'
import { SeriesPlanner } from './SeriesPlanner'

const states: [Series['status'], string][] = [['draft','草稿'],['active','制作中'],['archived','已归档']]

export function SeriesPage({ ops, products, themes, open, plan, batchQA, batchExport, initialId, planningApi, openTask, settings }: Omit<OpsPage,'products'> & {
  products:ProductSummary[] | undefined
  plan: (id: string) => void; batchQA: (ids: string[]) => void; batchExport?: (ids: string[], name: string) => Promise<void>
  initialId?:string
  planningApi:ApiSettings;openTask:(id:string)=>void;settings:()=>void
}) {
  const [draft, setDraft] = useState(() => ops.read().series.find(item => item.id === initialId))
  const action = useAction()
  const saved = ops.value.series.find(item => item.id === draft?.id)
  const members = products?.filter(product => saved?.productIds.includes(product.id)) ?? []
  const dirty = Boolean(saved && draft && (saved.name !== draft.name || saved.description !== draft.description ||
    saved.category !== draft.category || saved.themeId !== draft.themeId || saved.productIds.join(',') !== draft.productIds.join(',')))
  function change(fields: Partial<Series>) { setDraft(current => current && { ...current, ...fields }) }
  async function store(series: Series) {
    const previous = ops.read().series.some(item => item.id === series.id)
    requireSaved(await ops.update(state => ({ ...state, series: previous
      ? state.series.map(item => item.id === series.id ? { ...series,planning:item.planning } : item) : [...state.series, series] })), ops.lastError)
    setDraft(series)
    action.setMessage('系列已保存。')
  }
  return <OpsMain title="产品系列" subtitle="组织产品、复用视觉，按系列规划、检查和打包。">
    <Alert message={action.message} />
    <div className="ops-split"><Panel title="系列列表">
      <button type="button" className="btn solid" onClick={() => setDraft(newSeries())}>新建系列</button>
      {!ops.value.series.length && <p className="ops-muted">还没有系列。</p>}
      {ops.value.series.map(series => <button className="ops-list-button" aria-pressed={draft?.id === series.id} key={series.id}
        onClick={() => setDraft(series)}><strong>{series.name}</strong><small>{products ? series.productIds.filter(id => products.some(p => p.id === id)).length : series.productIds.length} 款 · {states.find(([id]) => id === series.status)?.[1]}</small></button>)}
    </Panel>
    {draft ? <div className="ops-stack"><Panel title={draft.name || '新建系列'}>
      <div className="ops-fields"><Field label="系列名称" value={draft.name} onChange={name => change({ name })} />
        <Field label="系列分类" value={draft.category} onChange={category => change({ category })} />
        <SelectField label="系列主题" value={draft.themeId} choices={[[ '', '沿用单品主题' ], ...themeChoices(themes)]} onChange={themeId => change({ themeId })} />
        <SelectField label="系列状态" value={draft.status} choices={states} onChange={status => change({ status: status as Series['status'] })} /></div>
      <Field label="系列介绍" multi value={draft.description} onChange={description => change({ description })} />
      {saved && <div><a className="btn compact" href="#series-ai-planning">前往 AI 单品策划</a></div>}
      <ImageField label="系列封面" value={draft.cover} onChange={cover => change({ cover })} />
      <fieldset className="ops-fieldset"><legend>已有产品</legend>
        {products?.map(product => <div className="ops-row" key={product.id}>
          <Toggle label={product.info.name || '未命名产品'} checked={draft.productIds.includes(product.id)} onChange={include => change({
            productIds: include ? [...draft.productIds, product.id] : draft.productIds.filter(id => id !== product.id),
          })} />
          <small>{engineNames[product.engineId]}</small><button className="btn compact" onClick={() => open(product.id)}>编辑产品</button>
        </div>)}
        {!products && <p className="ops-muted">产品列表暂未就绪。</p>}
        {products?.length === 0 && <p className="ops-muted">产品库为空。</p>}
      </fieldset>
      <div className="ops-actions"><button className="btn solid" disabled={action.busy || !draft.name.trim()} onClick={() =>
        void action.run(() => store(amendSeries(draft, { name:draft.name.trim() }, '保存系列信息与产品关联')))}>保存系列</button>
      {saved && <>
        <button className="btn" onClick={() => plan(draft.id)}>规划系列产品</button>
        <button className="btn" disabled={!members.length} onClick={() => batchQA(members.map(product => product.id))}>批量检查</button>
        <button className="btn" disabled={!batchExport || !members.length || action.busy} onClick={() => {
          if (batchExport) void action.run(() => batchExport(members.map(product => product.id),saved.name))
        }}>导出系列 ZIP</button>
        <button className="btn" disabled={action.busy} onClick={() => void action.run(() =>
          store(amendSeries(newSeries(), { name:draft.name + '（副本）', description:draft.description, category:draft.category,
            cover:draft.cover, themeId:draft.themeId, productIds:draft.productIds }, '复制系列')))}>复制系列</button>
        <button className="btn" disabled={action.busy} onClick={() => {
          if (window.confirm('删除这个系列？系列中的产品仍会保存在产品库。')) void action.run(async () => {
            requireSaved(await ops.update(state => ({ ...state, series:state.series.filter(item => item.id !== draft.id) })), ops.lastError)
            setDraft(undefined)
          })
        }}>删除系列</button>
      </>}</div>
      <details><summary>更新记录</summary><p>创建于 {new Date(draft.createdAt).toLocaleString()}</p>
        <ul>{[...draft.history].reverse().map((entry,index) => <li key={index}>{new Date(entry.at).toLocaleString()} · {entry.note}</li>)}</ul></details>
    </Panel>
    {saved && <section id="series-ai-planning"><SeriesPlanner key={saved.id} series={saved} products={products} themes={themes} ops={ops}
      api={planningApi} openTask={openTask} settings={settings} dirty={dirty} /></section>}
    </div> : <Panel title="系列详情"><p className="ops-muted">选择一个系列，或新建一个系列。</p></Panel>}</div>
  </OpsMain>
}
