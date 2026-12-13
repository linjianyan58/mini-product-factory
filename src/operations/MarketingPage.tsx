import { useEffect, useRef, useState } from 'react'
import { Download } from 'lucide-react'
import { Field, ImageField, Panel, SelectField } from '../components/fields'
import { GenerationProgress } from '../components/generation-progress'
import { filename } from '../core/export'
import type { Project } from '../core/project'
import { modelConfigured, type ApiSettings } from '../services/completion'
import { requestValidatedConfiguration } from '../services/structured-generation'
import { hostedStorage } from '../services/server-workspace'
import { loadLiveSummary } from '../services/live-ops'
import { capturePlayer, captureResultCard, downloadPng, formatFileSize, inspectDataImage, renderArtwork, screens, sizes,
  supportedArtwork, type Artwork, type Screen } from './graphics'
import { allCopyAsText, angles, copyAsText, defaultFaqFor, emptyMarketing, marketingPrompt, parseMarketingCopy } from './marketing'
import { downloadMarketingBundle } from './marketing-bundle'
import { isAssetStale } from './marketing-kit'
import { MarketingKit } from './MarketingKit'
import { packagingFields, templates } from './marketing-format'
import { now, type Marketing } from './model'
import { Alert, copyText, OpsMain, ProductSelect, requireSaved, useAction } from './ui'
import type { OpsPage, OpsStore } from './workspace'

const useKinds = ['商品封面','商品卖点图','产品功能展示图','测试过程截图','结果展示图','使用教程图','商品详情长图']
function Studio({ ops,project,api,imageApi,settings }: { ops: OpsStore; project: Project; api: ApiSettings; imageApi:ApiSettings; settings: () => void }) {
  const [pack,setPack] = useState(() => ops.read().marketing[project.id] ?? emptyMarketing(project))
  const [raw,setRaw] = useState('')
  const [screen,setScreen] = useState<Screen>('reset')
  const [art,setArt] = useState(() => supportedArtwork(project.theme,pack.name,pack.subtitle,pack.selling || pack.introduction))
  const [kind,setKind] = useState(useKinds[0])
  const [preview,setPreview] = useState('')
  const [imageName,setImageName] = useState('')
  const [generating,setGenerating] = useState(false)
  const [copyStage, setCopyStage] = useState('')
  const [syncedShopPrice, setSyncedShopPrice] = useState('')
  const copyRequest = useRef<AbortController>()
  const action = useAction()
  useEffect(() => () => copyRequest.current?.abort(), [])
  useEffect(() => {
    if (!hostedStorage || pack.price?.trim()) return
    let active = true
    void loadLiveSummary().then(summary => {
      if (!active) return
      const rawPrice = summary.configs?.[project.id]?.shop?.price?.trim()
      if (!rawPrice) return
      const normalized = rawPrice.replace(/^[¥￥]\s*/, '').trim() || rawPrice
      setPack(previous => (previous.price?.trim() ? previous : { ...previous, price: normalized }))
      setSyncedShopPrice(normalized)
    }).catch(() => undefined)
    return () => { active = false }
  }, [project.id])
  function change(fields: Partial<Marketing>) { setPack(previous => ({ ...previous,...fields })) }
  function editArt(fields: Partial<Artwork>) { setArt(previous => ({ ...previous,...fields }));setPreview('') }
  async function persist(next:Marketing) {
    requireSaved(await ops.update(state => ({ ...state,marketing:{ ...state.marketing,[project.id]:next } })), ops.lastError)
    setPack(next)
  }
  async function save(next = pack) {
    await persist(next)
    action.setMessage('商品素材已保存。')
  }
  async function generateFiveCopies() {
    if (copyRequest.current || action.busy) return
    const controller = new AbortController()
    copyRequest.current = controller
    setCopyStage('正在创作 5 版小红书爆款文案…')
    try {
      const added = await requestValidatedConfiguration({
        api,
        prompt,
        signal: controller.signal,
        repair: '上次输出的 5 版文案 JSON 格式或方向不符合要求。请仅返回包含 variants 数组的单个合法 JSON 对象（英文双引号，正文换行写 \\n，五种 angle 各出现一次，不得含虚假销量或好评承诺）。',
        onRepair: () => setCopyStage('检测到返回格式偏差，正在自动修复重试（1/1）…'),
        parse: text => {
          setRaw(text)
          return parseMarketingCopy(text, pack.price)
        },
      })
      if (controller.signal.aborted) return
      const next = { ...pack, copy: [...pack.copy, ...added] }
      setCopyStage('正在自动保存生成的文案…')
      await persist(next)
      action.setMessage(`已生成并自动保存 ${added.length} 版小红书文案。`)
    } catch (cause) {
      if (controller.signal.aborted) {
        action.setMessage('已取消生成文案。')
        return
      }
      throw cause
    } finally {
      if (copyRequest.current === controller) copyRequest.current = undefined
      setCopyStage('')
    }
  }
  async function refreshResultCard(replaceAssetId?: string) {
    const data = await captureResultCard(project)
    const id = crypto.randomUUID()
    const targetId = replaceAssetId ?? pack.aiKit?.completed.result
    const hasTarget = Boolean(targetId && pack.assets.some(item => item.id === targetId))
    const entry = { id, name: '产品结果卡片', data, createdAt: now(), projectUpdatedAt: project.updatedAt }
    const nextAssets = hasTarget
      ? pack.assets.map(item => (item.id === targetId ? { ...entry, name: item.name || entry.name } : item))
      : [...pack.assets, entry]
    const nextAiKit = pack.aiKit
      ? {
          ...pack.aiKit,
          completed: hasTarget && targetId === pack.aiKit.completed.result
            ? { ...pack.aiKit.completed, result: id }
            : pack.aiKit.completed,
        }
      : undefined
    await persist({ ...pack, assets: nextAssets, ...(nextAiKit ? { aiKit: nextAiKit } : {}) })
    action.setMessage('已更新结果卡片（按最新产品内容重新生成）。')
  }
  const prompt = marketingPrompt(project,pack)
  const setPreviewFor = (data: string) => { setPreview(data);setImageName(kind) }
  const previewMeta = preview ? inspectDataImage(preview) : undefined
  const previewDownloadName = preview ? filename(imageName.trim() || kind, previewMeta?.ext ?? 'png') : ''
  const staleAssets = pack.assets.filter(asset => isAssetStale(asset, project))
  return <>
    <MarketingKit project={project} pack={pack} api={api} imageApi={imageApi} editing={action.busy} setGenerating={setGenerating}
      save={persist} settings={settings} onPriceChange={price => change({ price })} />
    <Alert message={action.message} />
    <fieldset className="ops-marketing-fields" disabled={generating} aria-label="编辑商品与宣传素材">
    <Panel title="商品资料">
      <div className="ops-fields">
        {Object.entries(packagingFields).map(([field,label]) => {
          const key = field as keyof typeof packagingFields
          return <Field key={key} label={label} multi={!['name','subtitle'].includes(key)} value={pack[key]} onChange={value => change({ [key]:value })} />
        })}
        <Field label="商品售价（元，选填）" value={pack.price ?? ''} onChange={price => change({ price })} placeholder="例如 0.99；生成 5 版文案时将统一价格，留空禁止编造价格" />
      </div>
      {syncedShopPrice && pack.price === syncedShopPrice && (
        <p className="ops-muted">已自动同步展示馆售价：¥{syncedShopPrice}（保存商品资料后生效，也可按需修改）。</p>
      )}
      {!(pack.price ?? '').trim() && (
        <p className="ops-muted">未填写售价，AI 生成的文案将不含价格。</p>
      )}
      <div className="ops-fields"><ImageField label="商品封面" value={pack.cover} onChange={cover => change({cover})} />
        <ImageField label="商品预览图" value={pack.preview} onChange={preview => change({preview})} /></div>
      <div className="ops-actions">
        <button className="btn solid" disabled={action.busy} onClick={() => void action.run(() => save())}>保存商品资料及文案</button>
        <button
          className="btn"
          type="button"
          disabled={action.busy}
          onClick={() => {
            change({ faq: defaultFaqFor(project) })
            action.setMessage('已填充默认售后 FAQ，点击「保存商品资料及文案」即可保存。')
          }}
        >
          填充默认售后 FAQ
        </button>
      </div>
    </Panel>
    <Panel title="小红书文案" description="从产品的实际体验提炼五种文案方向。AI 生成或载入后会自动保存到服务器。">
      <div className="ops-actions">
        <button className="btn solid" disabled={action.busy || Boolean(copyStage) || !modelConfigured(api)} onClick={() => void action.run(generateFiveCopies)}>AI 生成五种文案</button>
        <button className="btn" disabled={Boolean(copyStage)} onClick={() => change({copy:[...pack.copy,{id:crypto.randomUUID(),angle:angles[4],title:'',body:'',selling:''}]})}>新建手动文案</button>
      </div>
      <GenerationProgress
        active={Boolean(copyStage)}
        stage={copyStage}
        estimate="5 版爆款文案约需 15–35 秒"
        onCancel={() => copyRequest.current?.abort()}
      />
      <details><summary>使用外部 AI</summary><div className="ops-stack">
        <button className="btn" onClick={() => void action.run(() => copyText(prompt))}>复制营销提示词</button>
        <Field label="粘贴营销 JSON" multi value={raw} onChange={setRaw} />
        <button className="btn" disabled={action.busy || Boolean(copyStage) || !raw.trim()} onClick={() => void action.run(async () => {
          const added = parseMarketingCopy(raw, pack.price)
          const next = { ...pack, copy: [...pack.copy, ...added] }
          await persist(next)
          setRaw('')
          action.setMessage(`已载入并自动保存 ${added.length} 版小红书文案。`)
        })}>校验并载入文案</button>
      </div></details>
      {pack.copy.map((item,index) => <details key={item.id}><summary>{item.angle} · {item.title || '文案 '+(index+1)}</summary>
        <div className="ops-stack"><SelectField label="文案方向" value={item.angle} choices={angles.map(angle => [angle,angle])} onChange={angle => change({copy:pack.copy.map(c => c.id === item.id ? {...c,angle} : c)})} />
          {(['title','body','selling'] as const).map(field => <Field key={field} label={{title:'标题',body:'正文',selling:'卖点'}[field]} multi={field !== 'title'} value={item[field]}
            onChange={value => change({copy:pack.copy.map(c => c.id === item.id ? {...c,[field]:value} : c)})} />)}
          <div className="ops-actions"><button className="btn" onClick={() => void action.run(() => copyText(copyAsText(item)))}>复制这版文案</button>
          <button className="btn" onClick={() => change({copy:pack.copy.filter(c => c.id !== item.id)})}>移除这版文案</button></div>
        </div>
      </details>)}
      {!!pack.copy.length && <div className="ops-actions">
        <button className="btn solid" disabled={action.busy} onClick={() => void action.run(() => save())}>保存全部文案</button>
        <button className="btn" type="button" onClick={() => void action.run(async () => {
          await copyText(allCopyAsText(pack))
          action.setMessage(`已复制全部 ${pack.copy.length} 版小红书文案。`)
        })}>一键复制全部文案</button>
      </div>}
    </Panel>
    <div id="marketing-artwork-panel">
    <Panel title="宣传图与实际播放器截图">
      <div className="ops-fields">
        <SelectField label="素材用途" value={kind} choices={useKinds.map(value => [value,value])} onChange={value => {
          setKind(value)
          if (value === '商品详情长图') editArt({size:'detail'})
        }} />
        <SelectField label="尺寸" value={art.size} choices={Object.entries(sizes).map(([id,[w,h,label]]) => [id,label+' · '+w+'×'+h])} onChange={size => editArt({size:size as Artwork['size']})} />
        <SelectField label="视觉模板" value={art.template} choices={Object.entries(templates)} onChange={template => editArt({template:template as Artwork['template']})} />
        <SelectField label="排版" value={art.layout} choices={[[ 'image','图片在上' ],['text','标题在上']]} onChange={layout => editArt({layout:layout as Artwork['layout']})} />
        <Field label="宣传图标题" value={art.title} onChange={title => editArt({title})} />
        <Field label="宣传图副标题" value={art.subtitle} onChange={subtitle => editArt({subtitle})} />
        <Field label="宣传图文案" multi value={art.body} onChange={body => editArt({body})} />
      </div>
      <div className="ops-actions">{(['background','ink','accent'] as const).map(key => <label key={key} className="field"><span>{{background:'背景色',ink:'文字色',accent:'强调色'}[key]}</span>
        <input type="color" value={art[key]} onChange={event => editArt({[key]:event.target.value})} /></label>)}
        <button className="btn" onClick={() => editArt({ title:pack.name,subtitle:pack.subtitle,body:pack.selling||pack.introduction,
          background:project.theme.background,ink:project.theme.textColor,accent:project.theme.primary })}>使用商品文案与主题</button></div>
      <ImageField label="宣传图画面" value={art.image} onChange={image => editArt({image})} />
      <div className="ops-actions">
        <button className="btn" disabled={!project.info.cover && !pack.cover} onClick={() => editArt({ image:pack.cover || project.info.cover })}>使用已有封面</button>
        <button className="btn" disabled={!project.theme.backgroundImage} onClick={() => editArt({ image:project.theme.backgroundImage })}>使用主题背景图</button>
        <button className="btn solid" disabled={action.busy} onClick={() => void action.run(async () => setPreviewFor(await renderArtwork(art)))}>生成宣传图预览</button>
      </div>
      <div className="ops-fields"><SelectField label="播放器截图页面" value={screen} choices={Object.entries(screens)} onChange={value => setScreen(value as Screen)} />
        <button className="btn" disabled={action.busy} onClick={() => void action.run(async () => {
          const data = await capturePlayer(project,screen);setPreview(data);setImageName(screens[screen])
        })}>捕捉真实播放器截图</button>
        <button className="btn" disabled={action.busy} onClick={() => void action.run(async () => {
          const data = await captureResultCard(project);setPreview(data);setImageName('播放器结果卡片')
        })}>生成播放器结果卡片</button></div>
      {preview && <div className="ops-stack">
        <img className="ops-art-preview" src={preview} alt="当前生成素材" />
        {previewMeta && (
          <div className="ops-asset-meta">
            <span>{previewMeta.width && previewMeta.height ? `${previewMeta.width}×${previewMeta.height} px · ` : ''}{formatFileSize(previewMeta.bytes)}</span>
            <small>下载文件名：{previewDownloadName}</small>
          </div>
        )}
        <Field label="素材名称" value={imageName} onChange={setImageName} />
        <div className="ops-actions">
          <button className="btn" onClick={() => downloadPng(preview, previewDownloadName)}>下载 PNG</button>
          <button className="btn" disabled={action.busy} onClick={() => void action.run(() => save({ ...pack,
            assets:[...pack.assets,{id:crypto.randomUUID(),name:imageName.trim()||kind,data:preview,createdAt:now(),projectUpdatedAt:project.updatedAt}] }))}>存入素材库</button>
          <button className="btn" onClick={() => editArt({ image:preview })}>作为宣传图画面</button>
          <button className="btn" disabled={action.busy} onClick={() => void action.run(() => save({ ...pack,preview }))}>设为商品预览图</button>
          <button className="btn" disabled={action.busy} onClick={() => void action.run(() => save({ ...pack,cover:preview }))}>设为商品封面</button>
        </div>
      </div>}
    </Panel>
    </div>
    <Panel title="素材库" description="已保存的宣传图与播放器截图；「选作排版底图」会将其填入上方宣传图画面。">
      <div className="ops-actions">
        <button
          type="button"
          className="btn solid"
          disabled={!pack.assets.length && !pack.copy.length && !pack.cover && !pack.preview}
          onClick={() => {
            const result = downloadMarketingBundle(project, pack)
            action.setMessage(`已导出营销素材包（共 ${result.count} 个文件，含 ${result.imageCount} 张图片）。`)
          }}
        ><Download size={16} />一键下载全部素材（ZIP）</button>
      </div>
      {staleAssets.length > 0 && (
        <div className="ops-stale-banner" role="note">
          <div>
            <strong>内容已变化，建议重新生成宣传图（{staleAssets.length} 张素材已滞后）</strong>
            <p>检测到你在生成宣传图后修改过产品内容（如结果文案或题目），结果卡片可能仍为旧内容，建议刷新后使用。</p>
          </div>
          <button type="button" className="btn compact solid" disabled={action.busy} onClick={() => void action.run(() => refreshResultCard())}>
            重新生成结果卡片
          </button>
        </div>
      )}
      {!pack.assets.length && <p className="ops-muted">这里会显示已保存的宣传图和播放器截图。</p>}
      <div className="ops-assets">{pack.assets.map(asset => {
        const meta = inspectDataImage(asset.data)
        const downloadName = filename(asset.name || '素材', meta.ext)
        const assetStale = isAssetStale(asset, project)
        const isResultAsset = pack.aiKit?.completed.result === asset.id || /结果/.test(asset.name)
        return <article key={asset.id}>
          <img src={asset.data} alt={asset.name} />
          <strong>{asset.name}</strong>
          {assetStale && <span className="ops-status-pill" data-tone="warning">内容已变化 · 建议重新生成</span>}
          <div className="ops-asset-meta">
            <span>{meta.width && meta.height ? `${meta.width}×${meta.height} px · ` : ''}{formatFileSize(meta.bytes)}</span>
            <small>文件：{downloadName}</small>
          </div>
          <div className="ops-actions">
            <button className="btn compact" onClick={() => downloadPng(asset.data, downloadName)}>下载</button>
            <button
              className="btn compact"
              title="填入上方「宣传图与实际播放器截图 → 宣传图画面」作为自定义海报底图"
              onClick={() => {
                editArt({ image: asset.data })
                action.setMessage(`已将「${asset.name}」填入上方「宣传图画面」用于自定义海报排版。`)
                document.getElementById('marketing-artwork-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
              }}
            >选作排版底图</button>
            {isResultAsset && assetStale && (
              <button className="btn compact" disabled={action.busy} onClick={() => void action.run(() => refreshResultCard(asset.id))}>更新结果卡</button>
            )}
            {pack.aiKit?.completed.cover === asset.id && pack.cover !== asset.data && <button className="btn compact" disabled={action.busy}
              onClick={() => void action.run(() => save({ ...pack,cover:asset.data }))}>设为商品封面</button>}
            <button className="btn compact" disabled={action.busy} onClick={() => {
              if (window.confirm('从素材库移除这张图片？')) void action.run(() => save({ ...pack,assets:pack.assets.filter(item => item.id !== asset.id) }))
            }}>移除</button>
          </div>
        </article>
      })}</div>
    </Panel>
    </fieldset>
  </>
}
export function MarketingPage({ ops,products,api,imageApi,initial,settings }: OpsPage & { api:ApiSettings; imageApi:ApiSettings; initial:string; settings: () => void }) {
  const [id,setId] = useState(initial)
  useEffect(() => {
    if (initial) setId(initial)
  }, [initial])
  const product = products.find(item => item.id === id) ?? products[0]
  const opsReady = ops.status !== 'loading' && ops.status !== 'unavailable'
  const [hydratedId, setHydratedId] = useState(() => (!ops.ensureProduct && opsReady ? (product?.id ?? '') : ''))
  useEffect(() => {
    const targetId = product?.id ?? ''
    if (!targetId || !opsReady) return
    if (!ops.ensureProduct) {
      setHydratedId(targetId)
      return
    }
    let active = true
    void ops.ensureProduct(targetId).finally(() => {
      if (active) setHydratedId(targetId)
    })
    return () => { active = false }
  }, [product?.id, opsReady])
  const hydrated = Boolean(product?.id) && hydratedId === product?.id
  return <OpsMain title="营销素材工作室" subtitle="为商品制作包装、销售文案和宣传图片。">
    <Panel title="选择商品"><ProductSelect products={products} value={product?.id ?? ''} onChange={setId} /></Panel>
    {product && (ops.status === 'loading' || (opsReady && !hydrated)) && <p className="ops-muted" role="status">正在加载该商品的营销素材…</p>}
    {product && opsReady && hydrated && <Studio key={product.id} project={product} ops={ops} api={api} imageApi={imageApi} settings={settings} />}
  </OpsMain>
}
