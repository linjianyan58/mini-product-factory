import { useEffect, useRef, useState } from 'react'
import { ExternalLink, RefreshCw, Store, Upload } from 'lucide-react'
import { Field, NumberField, Panel, SelectField } from '../components/fields'
import {
  defaultGlobalLiveSettings, defaultProductLiveConfig,
  type GlobalLiveSettings, type LiveAnnouncement, type ProductLiveConfig,
} from '../core/live'
import {
  loadLiveSummary, quickListProducts, saveLiveSettings, saveProductLiveConfig, uploadProductBuyerHtml,
  type LiveSummaryResponse, type ProductLiveStats, type StatBucket,
} from '../services/live-ops'
import { hostedStorage } from '../services/server-workspace'
import { formatFileSize } from './graphics'
import { Alert, OpsMain, ProductSelect, Toggle, useAction } from './ui'
import type { OpsPage } from './workspace'

type WindowKey = 'today' | 'last7d' | 'total'
const windowLabels: Record<WindowKey, string> = { today: '今日', last7d: '近 7 天', total: '累计总计' }
const emptyBucket: StatBucket = { openPv: 0, openUv: 0, completePv: 0, completeUv: 0 }
const emptyStats: ProductLiveStats = { today: emptyBucket, last7d: emptyBucket, total: emptyBucket }
const numberFormat = new Intl.NumberFormat('zh-CN')
const percentFormat = new Intl.NumberFormat('zh-CN', { style: 'percent', maximumFractionDigits: 1 })

function formatRate(openPv: number, completePv: number) {
  if (!openPv) return '—'
  return percentFormat.format(Math.min(1, completePv / openPv))
}

function AnnouncementFields({ value, onChange }: { value: LiveAnnouncement; onChange: (next: LiveAnnouncement) => void }) {
  return <>
    <Toggle label="启用底部公告" checked={value.enabled} onChange={enabled => onChange({ ...value, enabled })} />
    <div className="ops-fields">
      <Field label="公告角标" value={value.badge} onChange={badge => onChange({ ...value, badge })} placeholder="例如 更多体验" />
      <Field label="公告标题" value={value.title} onChange={title => onChange({ ...value, title })} placeholder="吸引点击的一句话标题" />
      <Field label="公告正文" value={value.body} multi onChange={body => onChange({ ...value, body })} placeholder="补充引流介绍，放在结果页最底部" />
      <Field label="跳转按钮文字" value={value.ctaLabel} onChange={ctaLabel => onChange({ ...value, ctaLabel })} placeholder="例如 前往产品展示馆" />
      <Field label="跳转链接（留空默认跳产品展示馆 /shop）" value={value.ctaUrl} onChange={ctaUrl => onChange({ ...value, ctaUrl })} placeholder="https://..." />
      <Field label="复制按钮文字（可选）" value={value.copyLabel} onChange={copyLabel => onChange({ ...value, copyLabel })} placeholder="例如 复制小红书号" />
      <Field label="点击复制的内容（可选）" value={value.copyText} onChange={copyText => onChange({ ...value, copyText })} placeholder="留空则不显示复制按钮" />
    </div>
  </>
}

type MetricsCatalogItem = Pick<OpsPage['products'][number], 'id' | 'engineId' | 'updatedAt'> & {
  info: Pick<OpsPage['products'][number]['info'], 'name'>
}

export function MetricsPage({ ops, products, remove }: Omit<OpsPage, 'products'> & {
  products: MetricsCatalogItem[]
  remove?: (id: string) => Promise<void>
}) {
  const action = useAction()
  const [summary, setSummary] = useState<LiveSummaryResponse>()
  const [loading, setLoading] = useState(hostedStorage)
  const [windowKey, setWindowKey] = useState<WindowKey>('total')
  const [productId, setProductId] = useState(products[0]?.id ?? '')
  const [globalDraft, setGlobalDraft] = useState<GlobalLiveSettings>(defaultGlobalLiveSettings)
  const [productDraft, setProductDraft] = useState<ProductLiveConfig>(defaultProductLiveConfig)
  const htmlUploadRef = useRef<HTMLInputElement>(null)

  const selectedId = products.some(item => item.id === productId) ? productId : (products[0]?.id ?? '')
  const marketing = selectedId ? ops.value.marketing[selectedId] : undefined
  const syncedFields = marketing
    ? [
        marketing.name?.trim() && '名称',
        marketing.subtitle?.trim() && '副标题',
        marketing.cover?.trim() && '封面',
        marketing.introduction?.trim() && '简介',
        marketing.selling?.trim() && '卖点',
        marketing.scenarios?.trim() && '适用场景',
        marketing.instructions?.trim() && '使用说明',
        marketing.delivery?.trim() && '交付说明',
        marketing.notices?.trim() && '注意事项',
        marketing.faq?.trim() && 'FAQ',
      ].filter((value): value is string => Boolean(value))
    : []

  async function refresh() {
    if (!hostedStorage) return
    setLoading(true)
    try {
      const data = await loadLiveSummary()
      setSummary(data)
      setGlobalDraft(data.settings)
      const targetId = products.some(item => item.id === productId) ? productId : (products[0]?.id ?? '')
      if (targetId) setProductDraft(data.configs[targetId] ?? defaultProductLiveConfig())
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (!hostedStorage) return
    void refresh().catch(() => {})
  }, [])
  const opsReady = ops.status !== 'loading' && ops.status !== 'unavailable'
  useEffect(() => {
    if (selectedId && opsReady) void ops.ensureProduct?.(selectedId)
  }, [selectedId, opsReady])

  useEffect(() => {
    if (!summary || !selectedId) return
    setProductDraft(summary.configs[selectedId] ?? defaultProductLiveConfig())
  }, [selectedId])

  if (!hostedStorage) {
    return <OpsMain title="经营数据与远程运营" subtitle="统计产品打开与完成次数，远程修改展示文案、底部公告与公开产品展示馆。">
      <Panel title="需要连接到服务器工作区">
        <p className="ops-muted">当前为静态预览模式。部署并登录服务器工作区后，导出的 HTML 会自动将打开和完成次数上报至服务器，并支持随时远程调整底部公告、展示文案和产品展示馆上架信息。</p>
      </Panel>
    </OpsMain>
  }

  const statsMap = summary?.stats ?? {}
  const totals = products.reduce(
    (acc, item) => {
      const bucket = (statsMap[item.id] ?? emptyStats)[windowKey]
      return {
        openPv: acc.openPv + bucket.openPv,
        openUv: acc.openUv + bucket.openUv,
        completePv: acc.completePv + bucket.completePv,
      }
    },
    { openPv: 0, openUv: 0, completePv: 0 },
  )

  const shopUrl = typeof window !== 'undefined' ? `${window.location.origin}/shop` : '/shop'
  const unlistedIds = products.filter(item => !(summary?.configs[item.id]?.shop.listed)).map(item => item.id)

  async function handleQuickList(ids: string[], successText: string) {
    if (!ids.length) return
    const res = await quickListProducts(ids)
    setSummary(prev => prev ? { ...prev, configs: { ...prev.configs, ...res.configs } } : prev)
    if (selectedId && res.configs[selectedId]) {
      setProductDraft(res.configs[selectedId])
    }
    action.setMessage(successText)
  }

  return <OpsMain title="经营数据与远程运营" subtitle="自动统计每个数字产品的打开和完成次数，随时远程更新公告、文案，并管理对外产品展示馆。">
    <Alert message={action.message} />

    <Panel title="实时数据看板" description="买家在正常联网浏览器中打开与完成产品时会自动匿名上报；工作台预览与 QA 检查不会计入统计。">
      <div className="ops-actions">
        {(Object.entries(windowLabels) as [WindowKey, string][]).map(([key, label]) => (
          <button key={key} type="button" className={`btn compact${windowKey === key ? ' solid' : ''}`} onClick={() => setWindowKey(key)}>
            {label}
          </button>
        ))}
        <button type="button" className="btn compact" disabled={loading || action.busy} onClick={() => void action.run(() => refresh())}>
          <RefreshCw size={14} />刷新数据
        </button>
        {unlistedIds.length > 0 && (
          <button
            type="button"
            className="btn compact solid"
            disabled={loading || action.busy}
            onClick={() => void action.run(() => handleQuickList(unlistedIds, `已一键上架 ${unlistedIds.length} 个未上架产品（默认 ¥0.99）。`))}
          >
            <Store size={14} />一键上架全部（{unlistedIds.length}）
          </button>
        )}
        <a className="btn compact" href="/shop" target="_blank" rel="noopener noreferrer">
          <ExternalLink size={14} />查看公开展示馆（{shopUrl}）
        </a>
      </div>

      <div className="ops-kpi-grid">
        <div className="ops-kpi-card"><span>打开次数（PV）</span><strong>{numberFormat.format(totals.openPv)}</strong></div>
        <div className="ops-kpi-card"><span>独立访客（UV）</span><strong>{numberFormat.format(totals.openUv)}</strong></div>
        <div className="ops-kpi-card"><span>完成次数</span><strong>{numberFormat.format(totals.completePv)}</strong></div>
        <div className="ops-kpi-card"><span>平均完成率</span><strong>{formatRate(totals.openPv, totals.completePv)}</strong></div>
      </div>

      <div className="ops-table">
        <table>
          <thead>
            <tr>
              <th>产品名称</th>
              <th>打开次数</th>
              <th>独立访客</th>
              <th>完成次数</th>
              <th>完成率</th>
              <th>底部公告</th>
              <th>展示馆</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            {products.map(item => {
              const bucket = (statsMap[item.id] ?? emptyStats)[windowKey]
              const cfg = summary?.configs[item.id] ?? defaultProductLiveConfig()
              const code = summary?.productCodes?.[item.id]
              return <tr key={item.id}>
                <th>{code && <code style={{ marginRight: 6, fontSize: 12 }}>{code}</code>}{item.info.name || '未命名产品'}</th>
                <td>{numberFormat.format(bucket.openPv)}</td>
                <td>{numberFormat.format(bucket.openUv)}</td>
                <td>{numberFormat.format(bucket.completePv)}</td>
                <td>{formatRate(bucket.openPv, bucket.completePv)}</td>
                <td>{cfg.announcementMode === 'off' ? '已关闭' : cfg.announcementMode === 'custom' ? '自定义' : '继承全局'}</td>
                <td>{cfg.shop.listed ? `已上架（¥${cfg.shop.price || '—'} · ${cfg.shop.pointsCost ?? 1}点${summary?.deliverableIds?.includes(item.id) ? '' : ' · 需先导出版本'}）` : '未上架'}</td>
                <td>
                  <div className="ops-actions">
                    {!cfg.shop.listed && (
                      <button
                        type="button"
                        className="btn compact solid"
                        disabled={loading || action.busy}
                        onClick={() => void action.run(() => handleQuickList([item.id], `已一键上架「${item.info.name || '未命名产品'}」（默认 ¥0.99）。`))}
                      >
                        一键上架
                      </button>
                    )}
                    <button type="button" className="btn compact" onClick={() => setProductId(item.id)}>
                      {item.id === selectedId ? '正在编辑' : '配置'}
                    </button>
                    {remove && (
                      <button
                        type="button"
                        className="btn compact danger"
                        disabled={loading || action.busy}
                        onClick={() => {
                          const name = item.info.name || '未命名产品'
                          if (!window.confirm(`确定删除「${name}」？删除后不可恢复，并会同步从展示馆移除。`)) return
                          void action.run(async () => {
                            await remove(item.id)
                            action.setMessage(`已删除「${name}」。`)
                          })
                        }}
                      >
                        删除
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            })}
            {!products.length && <tr><td colSpan={8} className="ops-muted">暂无产品，请先新建或导入产品。</td></tr>}
          </tbody>
        </table>
      </div>
    </Panel>

    {products.length > 0 && <Panel title="单品展示馆上架与底部公告" description="展示名称、副标题、简介、卖点与封面自动同步自「营销素材」（未填写时回退到产品基础信息）；此处只需配置售价、跳转链接与公告。">
      <div className="ops-fields">
        <ProductSelect products={products} value={selectedId} onChange={setProductId} />
        <SelectField
          label="底部公告策略"
          value={productDraft.announcementMode}
          choices={[
            ['inherit', '继承全局默认公告'],
            ['custom', '使用本产品独立公告'],
            ['off', '关闭本产品底部公告'],
          ]}
          onChange={mode => setProductDraft(prev => ({ ...prev, announcementMode: mode as ProductLiveConfig['announcementMode'] }))}
        />
      </div>

      {productDraft.announcementMode === 'custom' && <div className="ops-fieldset ops-stack">
        <strong>本产品独立底部公告</strong>
        <AnnouncementFields
          value={productDraft.announcement}
          onChange={announcement => setProductDraft(prev => ({ ...prev, announcement }))}
        />
      </div>}

      <div className="ops-fieldset ops-stack">
        <p className="ops-muted">
          {syncedFields.length
            ? `已自动同步「营销素材」：${syncedFields.join('、')}`
            : '该产品尚未填写「营销素材」，展示馆将自动使用产品基础信息。'}
        </p>
        <Toggle
          label="上架到公开「产品展示馆」（/shop）"
          checked={productDraft.shop.listed}
          onChange={listed => setProductDraft(prev => ({ ...prev, shop: { ...prev.shop, listed } }))}
        />
        <div className="ops-fields">
          <Field label="展示售价（元）" value={productDraft.shop.price} placeholder="例如 0.99"
            onChange={price => setProductDraft(prev => ({ ...prev, shop: { ...prev.shop, price } }))} />
          <Field label="划线原价（可选）" value={productDraft.shop.originalPrice} placeholder="例如 19.9"
            onChange={originalPrice => setProductDraft(prev => ({ ...prev, shop: { ...prev.shop, originalPrice } }))} />
          <Field label="卖点角标" value={productDraft.shop.badge} placeholder="例如 热销 / 新品"
            onChange={badge => setProductDraft(prev => ({ ...prev, shop: { ...prev.shop, badge } }))} />
          <Field label="购买按钮文字" value={productDraft.shop.buyLabel} placeholder="点击购买卡密"
            onChange={buyLabel => setProductDraft(prev => ({ ...prev, shop: { ...prev.shop, buyLabel } }))} />
          <Field label="发卡网 / 购买跳转链接（留空则用全局链接）" value={productDraft.shop.buyUrl} placeholder="https://..."
            onChange={buyUrl => setProductDraft(prev => ({ ...prev, shop: { ...prev.shop, buyUrl } }))} />
          <NumberField label="兑换所需卡密点数" value={productDraft.shop.pointsCost ?? 1} min={1} max={100} step={1}
            onChange={pointsCost => setProductDraft(prev => ({ ...prev, shop: { ...prev.shop, pointsCost } }))} />
          <NumberField label="排序权重（越小越靠前）" value={productDraft.shop.order} min={0} max={9999} step={1}
            onChange={order => setProductDraft(prev => ({ ...prev, shop: { ...prev.shop, order } }))} />
        </div>
      </div>

      <div className="ops-actions">
        <button type="button" className="btn solid" disabled={!selectedId || action.busy} onClick={() => void action.run(async () => {
          const saved = await saveProductLiveConfig(selectedId, productDraft)
          setProductDraft(saved)
          setSummary(prev => prev ? { ...prev, configs: { ...prev.configs, [selectedId]: saved } } : prev)
          action.setMessage('已保存该产品的展示馆上架状态与公告配置。')
        })}>保存上架与公告配置</button>
        <input
          ref={htmlUploadRef}
          type="file"
          accept=".html,.htm,text/html"
          style={{ display: 'none' }}
          onChange={event => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (!file || !selectedId) return
            void action.run(async () => {
              const html = await file.text()
              const res = await uploadProductBuyerHtml(selectedId, file.name, html)
              setSummary(prev => prev ? {
                ...prev,
                deliverableIds: [...new Set([...(prev.deliverableIds ?? []), selectedId])],
                uploadedHtmlMeta: { ...(prev.uploadedHtmlMeta ?? {}), [selectedId]: { filename: res.filename, bytes: res.bytes, updatedAt: res.updatedAt } },
              } : prev)
              action.setMessage(`已上传最新买家 HTML「${res.filename}」（${formatFileSize(res.bytes)}），线上用户与分享链接已同步更新。`)
            })
          }}
        />
        <button type="button" className="btn" disabled={!selectedId || action.busy} onClick={() => htmlUploadRef.current?.click()}>
          <Upload size={14} />上传最新买家 HTML
        </button>
        {selectedId && summary?.deliverableIds?.includes(selectedId) && (
          <a className="btn" href={`/play/${encodeURIComponent(selectedId)}`} target="_blank" rel="noopener noreferrer">
            <ExternalLink size={14} />在线预览
          </a>
        )}
      </div>
      {selectedId && (
        <p className="ops-muted">
          {summary?.uploadedHtmlMeta?.[selectedId]
            ? `已手动上传最新买家 HTML：${summary.uploadedHtmlMeta[selectedId].filename}（${formatFileSize(summary.uploadedHtmlMeta[selectedId].bytes)} · ${new Date(summary.uploadedHtmlMeta[selectedId].updatedAt).toLocaleString()}）`
            : summary?.deliverableIds?.includes(selectedId)
              ? '当前线上播放使用最近一次导出的买家 HTML，也可点击上方「上传最新买家 HTML」直接覆盖更新。'
              : '该产品暂未生成可在线播放的买家 HTML，请先导出或点击上方「上传最新买家 HTML」。'}
        </p>
      )}
    </Panel>}

    <Panel title="全局产品展示馆与默认引流公告" description="设置展示馆公开信息，以及未单独覆盖产品的默认底部公告。">
      <div className="ops-fields">
        <Field label="展示馆标题" value={globalDraft.shopTitle} onChange={shopTitle => setGlobalDraft(prev => ({ ...prev, shopTitle }))} />
        <Field label="默认发卡网购买链接（全店通用）" value={globalDraft.defaultBuyUrl ?? ''} placeholder="https://你的发卡网链接..."
          onChange={defaultBuyUrl => setGlobalDraft(prev => ({ ...prev, defaultBuyUrl }))} />
        <Field label="客服/引流联系方式标签" value={globalDraft.contactLabel} onChange={contactLabel => setGlobalDraft(prev => ({ ...prev, contactLabel }))} />
        <Field label="客服/引流联系方式内容（可选）" value={globalDraft.contactValue} placeholder="例如 小红书号 26116966114"
          onChange={contactValue => setGlobalDraft(prev => ({ ...prev, contactValue }))} />
        <Field label="展示馆副标题" multi value={globalDraft.shopSubtitle}
          onChange={shopSubtitle => setGlobalDraft(prev => ({ ...prev, shopSubtitle }))} />
      </div>

      <div className="ops-fieldset ops-stack">
        <Toggle label="全局默认开启底部引流公告" checked={globalDraft.defaultEnabled}
          onChange={defaultEnabled => setGlobalDraft(prev => ({ ...prev, defaultEnabled }))} />
        <AnnouncementFields
          value={globalDraft.announcement}
          onChange={announcement => setGlobalDraft(prev => ({ ...prev, announcement }))}
        />
      </div>

      <div className="ops-actions">
        <button type="button" className="btn solid" disabled={action.busy} onClick={() => void action.run(async () => {
          const saved = await saveLiveSettings(globalDraft)
          setGlobalDraft(saved)
          setSummary(prev => prev ? { ...prev, settings: saved } : prev)
          action.setMessage('已保存全局展示馆与默认公告设置。')
        })}>保存全局设置</button>
      </div>
    </Panel>
  </OpsMain>
}
