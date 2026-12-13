import { useEffect, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Copy, Download, KeyRound, Plus, ReceiptText, RefreshCw, Users, X } from 'lucide-react'
import { Field, NumberField, Panel } from '../components/fields'
import { download } from '../core/export'
import {
  adjustShopUserPoints, approveXhsOrder, deleteCardKey, generateCardKeys, grantShopUserProduct, loadCardKeys, loadShopUsers, loadXhsOrders,
  revokeCardKey, revokeShopUserProduct, revokeXhsOrder,
  type CardKeysResponse, type ShopUsersResponse, type XhsOrdersResponse,
} from '../services/live-ops'
import { hostedStorage } from '../services/server-workspace'
import { Alert, copyText, OpsMain, useAction } from './ui'

const FIXED_POINTS = [1, 5, 10] as const
const PAGE_SIZE = 20

export function FulfillmentPage() {
  const action = useAction()
  const [section, setSection] = useState<'keys' | 'xhs' | 'users'>('keys')
  const [loading, setLoading] = useState(hostedStorage)
  const [cardKeys, setCardKeys] = useState<CardKeysResponse>()
  const [xhsOrders, setXhsOrders] = useState<XhsOrdersResponse>()
  const [shopUsers, setShopUsers] = useState<ShopUsersResponse>()
  const [userQuery, setUserQuery] = useState('')
  const [userPage, setUserPage] = useState(1)
  const [grantPick, setGrantPick] = useState<Record<string, string>>({})

  // Card-key generation state
  const [keyCount, setKeyCount] = useState(20)
  const [keyPoints, setKeyPoints] = useState<1 | 5 | 10>(1)
  const [keyPrefix, setKeyPrefix] = useState('GYY')
  const [keyNote, setKeyNote] = useState('')
  const [lastCreated, setLastCreated] = useState<string[]>([])

  // Card-key filter & pagination
  const [keyStatusFilter, setKeyStatusFilter] = useState<'all' | 'active' | 'used' | 'revoked'>('active')
  const [keyPointsFilter, setKeyPointsFilter] = useState<'all' | '1' | '5' | '10' | 'other'>('all')
  const [keyQuery, setKeyQuery] = useState('')
  const [keyPage, setKeyPage] = useState(1)

  // Xiaohongshu order filter & pagination
  const [xhsFilter, setXhsFilter] = useState<'pending' | 'all' | 'approved' | 'revoked'>('pending')
  const [xhsQuery, setXhsQuery] = useState('')
  const [xhsPage, setXhsPage] = useState(1)

  async function refresh() {
    if (!hostedStorage) return
    setLoading(true)
    try {
      const [keysData, ordersData, usersData] = await Promise.all([loadCardKeys(), loadXhsOrders(), loadShopUsers()])
      setCardKeys(keysData)
      setXhsOrders(ordersData)
      setShopUsers(usersData)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (!hostedStorage) return
    void refresh().catch(() => {})
  }, [])

  useEffect(() => { setKeyPage(1) }, [keyStatusFilter, keyPointsFilter, keyQuery])
  useEffect(() => { setXhsPage(1) }, [xhsFilter, xhsQuery])
  useEffect(() => { setUserPage(1) }, [userQuery])

  const filteredKeys = useMemo(() => {
    const q = keyQuery.trim().toLowerCase()
    return (cardKeys?.keys ?? []).filter(k => {
      const isActive = k.status === 'active' && k.remainingPoints > 0
      const isUsed = k.status === 'used' || (k.status === 'active' && k.remainingPoints <= 0)
      if (keyStatusFilter === 'active' && !isActive) return false
      if (keyStatusFilter === 'used' && !isUsed) return false
      if (keyStatusFilter === 'revoked' && k.status !== 'revoked') return false

      if (keyPointsFilter === '1' && k.totalPoints !== 1) return false
      if (keyPointsFilter === '5' && k.totalPoints !== 5) return false
      if (keyPointsFilter === '10' && k.totalPoints !== 10) return false
      if (keyPointsFilter === 'other' && [1, 5, 10].includes(k.totalPoints)) return false

      if (q) {
        const hay = [k.code, k.note, ...k.redemptions.map(r => r.productName)].join(' ').toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [cardKeys, keyStatusFilter, keyPointsFilter, keyQuery])

  const filteredActiveCodes = useMemo(
    () => filteredKeys.filter(k => k.status === 'active' && k.remainingPoints > 0).map(k => k.code),
    [filteredKeys],
  )

  const keyTotalPages = Math.max(1, Math.ceil(filteredKeys.length / PAGE_SIZE))
  const safeKeyPage = Math.min(keyPage, keyTotalPages)
  const pagedKeys = filteredKeys.slice((safeKeyPage - 1) * PAGE_SIZE, safeKeyPage * PAGE_SIZE)

  const filteredOrders = useMemo(() => {
    const q = xhsQuery.trim().toLowerCase()
    return (xhsOrders?.orders ?? []).filter(o => {
      if (xhsFilter !== 'all' && o.reviewStatus !== xhsFilter) return false
      if (q) {
        const hay = [o.orderNo, o.username, o.productName, o.ocrSummary, o.ocrStatusText].join(' ').toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [xhsOrders, xhsFilter, xhsQuery])

  const xhsTotalPages = Math.max(1, Math.ceil(filteredOrders.length / PAGE_SIZE))
  const safeXhsPage = Math.min(xhsPage, xhsTotalPages)
  const pagedOrders = filteredOrders.slice((safeXhsPage - 1) * PAGE_SIZE, safeXhsPage * PAGE_SIZE)

  const filteredUsers = useMemo(() => {
    const q = userQuery.trim().toLowerCase()
    return (shopUsers?.users ?? []).filter(u => {
      if (!q) return true
      const hay = [
        u.username,
        u.nickname,
        ...u.products.map(p => `${p.productCode} ${p.productName}`),
      ].join(' ').toLowerCase()
      return hay.includes(q)
    })
  }, [shopUsers, userQuery])

  const userTotalPages = Math.max(1, Math.ceil(filteredUsers.length / PAGE_SIZE))
  const safeUserPage = Math.min(userPage, userTotalPages)
  const pagedUsers = filteredUsers.slice((safeUserPage - 1) * PAGE_SIZE, safeUserPage * PAGE_SIZE)

  if (!hostedStorage) {
    return (
      <OpsMain title="卡密与订单核销" subtitle="管理发卡网通用点数卡密与小红书订单核销审查。">
        <Panel title="需要连接到服务器工作区">
          <p className="ops-muted">当前为静态预览模式。部署并登录服务器工作区后，即可管理发卡网卡密与小红书订单核销记录。</p>
        </Panel>
      </OpsMain>
    )
  }

  const pointsTagLabel = keyPointsFilter === 'all' ? '全部面额' : keyPointsFilter === 'other' ? '其他面额' : `${keyPointsFilter}点`

  return (
    <OpsMain title="卡密与订单核销" subtitle="集中管理发卡网通用点数卡密（1点 / 5点 / 10点）与小红书订单号 + 截图核销审查。">
      <Alert message={action.message} />

      <div className="ops-actions" style={{ marginBottom: 14 }}>
        <button type="button" className={`btn${section === 'keys' ? ' solid' : ''}`} onClick={() => setSection('keys')}>
          <KeyRound size={15} />通用点数卡密（可用 {cardKeys?.stats.active ?? 0}）
        </button>
        <button type="button" className={`btn${section === 'xhs' ? ' solid' : ''}`} onClick={() => setSection('xhs')}>
          <ReceiptText size={15} />小红书订单审查（待审 {xhsOrders?.stats.pending ?? 0}）
        </button>
        <button type="button" className={`btn${section === 'users' ? ' solid' : ''}`} onClick={() => setSection('users')}>
          <Users size={15} />用户开通管理（{shopUsers?.stats.totalUsers ?? 0} 人）
        </button>
        <button type="button" className="btn" disabled={loading || action.busy} onClick={() => void action.run(() => refresh())}>
          <RefreshCw size={14} />刷新数据
        </button>
      </div>

      {section === 'keys' ? (
        <>
          <Panel title="批量生成通用点数卡密" description="选择固定点数（1 点 / 5 点 / 10 点）批量生成，每行一个可直接导入发卡网自动发货。">
            <div className="ops-stack">
              <div>
                <span className="ops-muted" style={{ display: 'block', marginBottom: 6, fontSize: 13 }}>选择卡密面额点数</span>
                <div className="ops-actions">
                  {FIXED_POINTS.map(pts => (
                    <button
                      key={pts}
                      type="button"
                      className={`btn${keyPoints === pts ? ' solid' : ''}`}
                      onClick={() => setKeyPoints(pts)}
                    >
                      {pts} 点卡密{pts === 1 ? '（单品）' : pts === 5 ? '（5款合集）' : '（10款畅玩）'}
                    </button>
                  ))}
                </div>
              </div>
              <div className="ops-fields">
                <NumberField label="批量生成数量（1–500）" value={keyCount} min={1} max={500} step={1} onChange={setKeyCount} />
                <Field label="卡密前缀" value={keyPrefix} placeholder="GYY" onChange={setKeyPrefix} />
                <Field label="批次备注（可选）" value={keyNote} placeholder={`例如 发卡网${keyPoints}点卡`} onChange={setKeyNote} />
              </div>
              <div className="ops-actions">
                <button type="button" className="btn solid" disabled={action.busy} onClick={() => void action.run(async () => {
                  const res = await generateCardKeys({ count: keyCount, points: keyPoints, prefix: keyPrefix, note: keyNote })
                  setLastCreated(res.created)
                  setCardKeys(await loadCardKeys())
                  action.setMessage(`已生成 ${res.count} 张 ${res.points} 点通用卡密，可直接复制导入发卡网。`)
                })}><KeyRound size={15} />生成 {keyCount} 张「{keyPoints} 点」卡密</button>
                {!!lastCreated.length && (
                  <button type="button" className="btn" onClick={() => void action.run(async () => {
                    await copyText(lastCreated.join('\n'))
                    action.setMessage(`已复制本次生成的 ${lastCreated.length} 张卡密。`)
                  })}><Copy size={14} />复制本次生成的 {lastCreated.length} 张</button>
                )}
              </div>
            </div>

            {!!lastCreated.length && (
              <div className="ops-fieldset ops-stack" style={{ marginTop: 12 }}>
                <strong>本次新生成卡密（每行 1 个，直接贴进发卡网）</strong>
                <textarea
                  readOnly
                  rows={Math.min(8, Math.max(3, lastCreated.length))}
                  value={lastCreated.join('\n')}
                  style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: 12.5 }}
                />
              </div>
            )}
          </Panel>

          <Panel title="卡密库存与筛选管理" description="支持按状态、面额点数与关键词筛选，并一键导出当前筛选出的可用卡密 TXT。">
            {cardKeys && (
              <div className="ops-kpi-grid">
                <div className="ops-kpi-card"><span>卡密总数</span><strong>{cardKeys.stats.total}</strong></div>
                <div className="ops-kpi-card"><span>可用卡密</span><strong>{cardKeys.stats.active}</strong></div>
                <div className="ops-kpi-card"><span>已用完</span><strong>{cardKeys.stats.used}</strong></div>
                <div className="ops-kpi-card"><span>剩余总点数</span><strong>{cardKeys.stats.remainingPoints}</strong></div>
              </div>
            )}

            <div className="ops-stack" style={{ marginTop: 12 }}>
              <div className="ops-actions">
                <span className="ops-muted" style={{ fontSize: 13 }}>状态：</span>
                {([['active', '可用'], ['all', '全部'], ['used', '已用完'], ['revoked', '已作废']] as const).map(([f, label]) => (
                  <button key={f} type="button" className={`btn compact${keyStatusFilter === f ? ' solid' : ''}`} onClick={() => setKeyStatusFilter(f)}>{label}</button>
                ))}
              </div>
              <div className="ops-actions">
                <span className="ops-muted" style={{ fontSize: 13 }}>面额：</span>
                {([['all', '全部面额'], ['1', '1 点'], ['5', '5 点'], ['10', '10 点'], ['other', '其他']] as const).map(([f, label]) => (
                  <button key={f} type="button" className={`btn compact${keyPointsFilter === f ? ' solid' : ''}`} onClick={() => setKeyPointsFilter(f)}>{label}</button>
                ))}
              </div>
              <div className="ops-fields">
                <Field label="搜索卡密 / 备注 / 已兑商品" value={keyQuery} placeholder="输入卡密前缀、备注或商品名…" onChange={setKeyQuery} />
              </div>
              {!!filteredActiveCodes.length && (
                <div className="ops-actions">
                  <button type="button" className="btn compact" onClick={() => void action.run(async () => {
                    await copyText(filteredActiveCodes.join('\n'))
                    action.setMessage(`已复制当前筛选的 ${filteredActiveCodes.length} 张可用卡密（${pointsTagLabel}）。`)
                  })}><Copy size={14} />复制筛选出的 {filteredActiveCodes.length} 张可用卡密</button>
                  <button type="button" className="btn compact" onClick={() => {
                    download(filteredActiveCodes.join('\n') + '\n', 'text/plain;charset=utf-8', `卡密-${pointsTagLabel}-${filteredActiveCodes.length}张.txt`)
                    action.setMessage(`已导出 ${filteredActiveCodes.length} 张可用卡密 TXT（${pointsTagLabel}）。`)
                  }}><Download size={14} />导出筛选可用卡密 TXT</button>
                </div>
              )}
            </div>

            <div className="ops-table" style={{ marginTop: 12 }}>
              <table>
                <thead>
                  <tr>
                    <th>卡密</th>
                    <th>面额（余/总）</th>
                    <th>状态</th>
                    <th>备注 / 兑换记录</th>
                    <th>创建时间</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {pagedKeys.map(k => (
                    <tr key={k.code}>
                      <th><code>{k.code}</code></th>
                      <td><strong>{k.remainingPoints}</strong> / {k.totalPoints} 点</td>
                      <td>{k.status === 'revoked' ? '已作废' : k.remainingPoints <= 0 ? '已用完' : '可用'}</td>
                      <td>{[k.note, ...k.redemptions.map(r => `已兑「${r.productName}」`)].filter(Boolean).join(' · ') || '—'}</td>
                      <td className="ops-muted" style={{ fontSize: 12 }}>{new Date(k.createdAt).toLocaleDateString()}</td>
                      <td>
                        <div className="ops-actions">
                          <button type="button" className="btn compact" onClick={() => void action.run(async () => {
                            await copyText(k.code)
                            action.setMessage(`已复制卡密 ${k.code}`)
                          })}>复制</button>
                          {k.status === 'active' && k.remainingPoints > 0 && (
                            <button type="button" className="btn compact" onClick={() => void action.run(async () => {
                              await revokeCardKey(k.code)
                              setCardKeys(await loadCardKeys())
                              action.setMessage(`已作废卡密 ${k.code}`)
                            })}>作废</button>
                          )}
                          <button type="button" className="btn compact danger" onClick={() => void action.run(async () => {
                            await deleteCardKey(k.code)
                            setCardKeys(await loadCardKeys())
                            action.setMessage(`已删除卡密 ${k.code}`)
                          })}>删除</button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {!pagedKeys.length && (
                    <tr><td colSpan={6} className="ops-muted">暂无符合筛选条件的卡密。</td></tr>
                  )}
                </tbody>
              </table>
            </div>

            {filteredKeys.length > 0 && (
              <div className="ops-actions" style={{ justifyContent: 'space-between', marginTop: 12 }}>
                <span className="ops-muted" style={{ fontSize: 13 }}>
                  共 {filteredKeys.length} 条记录 · 第 {safeKeyPage} / {keyTotalPages} 页
                </span>
                {keyTotalPages > 1 && (
                  <div className="ops-actions">
                    <button type="button" className="btn compact" disabled={safeKeyPage <= 1} onClick={() => setKeyPage(p => Math.max(1, p - 1))}>
                      <ChevronLeft size={14} />上一页
                    </button>
                    <button type="button" className="btn compact" disabled={safeKeyPage >= keyTotalPages} onClick={() => setKeyPage(p => Math.min(keyTotalPages, p + 1))}>
                      下一页<ChevronRight size={14} />
                    </button>
                  </div>
                )}
              </div>
            )}
          </Panel>
        </>
      ) : section === 'xhs' ? (
        <Panel title="小红书订单核销审查" description="用户提交小红书订单编号与订单截图，经 AI 双重核验一致即自动开通；全站一个订单编号仅限开通 1 款。您可在此抽查，发现假单或退单可一键收回产品并作废分享链接。">
          {xhsOrders && (
            <div className="ops-kpi-grid">
              <div className="ops-kpi-card"><span>待人工审查</span><strong>{xhsOrders.stats.pending}</strong></div>
              <div className="ops-kpi-card"><span>已确认通过</span><strong>{xhsOrders.stats.approved}</strong></div>
              <div className="ops-kpi-card"><span>已驳回收回</span><strong>{xhsOrders.stats.revoked}</strong></div>
              <div className="ops-kpi-card"><span>累计核销单数</span><strong>{xhsOrders.stats.total}</strong></div>
            </div>
          )}

          <div className="ops-stack" style={{ marginTop: 12 }}>
            <div className="ops-actions">
              {([['pending', '待审查'], ['all', '全部'], ['approved', '已通过'], ['revoked', '已收回']] as const).map(([f, label]) => (
                <button key={f} type="button" className={`btn compact${xhsFilter === f ? ' solid' : ''}`} onClick={() => setXhsFilter(f)}>{label}</button>
              ))}
            </div>
            <div className="ops-fields">
              <Field label="搜索订单号 / 用户账号 / 产品名" value={xhsQuery} placeholder="输入小红书订单编号、用户名或产品名…" onChange={setXhsQuery} />
            </div>
          </div>

          <div className="ops-table" style={{ marginTop: 12 }}>
            <table>
              <thead>
                <tr>
                  <th>订单编号</th>
                  <th>订单截图</th>
                  <th>用户 / 开通产品</th>
                  <th>AI 识别结果</th>
                  <th>审查状态</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {pagedOrders.map(o => (
                  <tr key={o.orderNo}>
                    <th>
                      <code>{o.orderNo}</code>
                      <div className="ops-muted" style={{ fontSize: 11.5 }}>{new Date(o.createdAt).toLocaleString()}</div>
                    </th>
                    <td>
                      <a href={o.screenshotUrl} target="_blank" rel="noopener noreferrer" title="点击查看大图">
                        <img
                          src={o.screenshotUrl}
                          alt={o.orderNo}
                          loading="lazy"
                          style={{ width: 56, height: 56, objectFit: 'cover', borderRadius: 8, border: '1px solid rgba(0,0,0,.1)' }}
                        />
                      </a>
                    </td>
                    <td>
                      <div><strong>@{o.username}</strong></div>
                      <div className="ops-muted">{o.productName}</div>
                    </td>
                    <td>
                      <div>{o.ocrStatusText || o.ocrStatus}</div>
                      {o.ocrSummary && <div className="ops-muted" style={{ fontSize: 12 }}>{o.ocrSummary}</div>}
                    </td>
                    <td>{o.reviewStatus === 'approved' ? '已通过' : o.reviewStatus === 'revoked' ? '已收回' : '待审查'}</td>
                    <td>
                      <div className="ops-actions">
                        {o.reviewStatus === 'pending' && (
                          <button type="button" className="btn compact solid" disabled={action.busy} onClick={() => void action.run(async () => {
                            await approveXhsOrder(o.orderNo)
                            setXhsOrders(await loadXhsOrders())
                            action.setMessage(`已确认通过小红书订单 ${o.orderNo}。`)
                          })}>确认通过</button>
                        )}
                        {o.reviewStatus !== 'revoked' && (
                          <button type="button" className="btn compact danger" disabled={action.busy} onClick={() => {
                            if (!window.confirm(`确定驳回订单「${o.orderNo}」并收回用户 @${o.username} 的「${o.productName}」？其分享链接也将同步作废。`)) return
                            void action.run(async () => {
                              await revokeXhsOrder(o.orderNo)
                              setXhsOrders(await loadXhsOrders())
                              action.setMessage(`已驳回订单 ${o.orderNo} 并收回产品。`)
                            })
                          }}>收回产品</button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {!pagedOrders.length && (
                  <tr><td colSpan={6} className="ops-muted">暂无符合条件的小红书订单核销记录。</td></tr>
                )}
              </tbody>
            </table>
          </div>

          {filteredOrders.length > 0 && (
            <div className="ops-actions" style={{ justifyContent: 'space-between', marginTop: 12 }}>
              <span className="ops-muted" style={{ fontSize: 13 }}>
                共 {filteredOrders.length} 条记录 · 第 {safeXhsPage} / {xhsTotalPages} 页
              </span>
              {xhsTotalPages > 1 && (
                <div className="ops-actions">
                  <button type="button" className="btn compact" disabled={safeXhsPage <= 1} onClick={() => setXhsPage(p => Math.max(1, p - 1))}>
                    <ChevronLeft size={14} />上一页
                  </button>
                  <button type="button" className="btn compact" disabled={safeXhsPage >= xhsTotalPages} onClick={() => setXhsPage(p => Math.min(xhsTotalPages, p + 1))}>
                    下一页<ChevronRight size={14} />
                  </button>
                </div>
              )}
            </div>
          )}
        </Panel>
      ) : (
        <Panel title="用户开通管理" description="查看所有展示馆注册用户，可直接按产品编号（如 P001）手动给任意用户开通产品，或点击已开通标签旁的 × 收回产品权限。">
          {shopUsers && (
            <div className="ops-kpi-grid">
              <div className="ops-kpi-card"><span>注册用户总数</span><strong>{shopUsers.stats.totalUsers}</strong></div>
              <div className="ops-kpi-card"><span>累计已开通产品次</span><strong>{shopUsers.stats.totalGrants}</strong></div>
              <div className="ops-kpi-card"><span>可开通产品数</span><strong>{shopUsers.catalog.length}</strong></div>
            </div>
          )}

          <div className="ops-fields" style={{ marginTop: 12 }}>
            <Field label="搜索用户账号 / 昵称 / 产品编号或名称" value={userQuery} placeholder="例如 xiaohongshu 或 P001…" onChange={setUserQuery} />
          </div>

          <div className="ops-table" style={{ marginTop: 12 }}>
            <table>
              <thead>
                <tr>
                  <th>用户账号</th>
                  <th>已开通产品（点 × 可收回）</th>
                  <th>后台手动开通产品</th>
                </tr>
              </thead>
              <tbody>
                {pagedUsers.map(u => {
                  const ownedIds = new Set(u.products.map(p => p.productId))
                  const available = (shopUsers?.catalog ?? []).filter(c => !ownedIds.has(c.id))
                  const chosenId = (grantPick[u.id] && available.some(a => a.id === grantPick[u.id]))
                    ? grantPick[u.id]
                    : (available[0]?.id ?? '')
                  return (
                    <tr key={u.id}>
                      <th>
                        <div><strong>{u.nickname}</strong> <span className="ops-muted">@{u.username}</span></div>
                        <div className="ops-muted" style={{ fontSize: 11.5 }}>余额 <strong>{u.points}</strong> 点 · 注册于 {new Date(u.createdAt).toLocaleDateString()}</div>
                        <div className="ops-actions" style={{ marginTop: 4, gap: 4 }}>
                          {[1, 5, 10].map(pts => (
                            <button
                              key={pts}
                              type="button"
                              className="btn compact"
                              disabled={action.busy}
                              onClick={() => void action.run(async () => {
                                const res = await adjustShopUserPoints(u.id, pts)
                                setShopUsers(await loadShopUsers())
                                action.setMessage(`已为用户 @${u.username} 增加 ${pts} 点（当前余额 ${res.points} 点）。`)
                              })}
                            >+{pts}点</button>
                          ))}
                        </div>
                      </th>
                      <td>
                        {u.products.length === 0 ? (
                          <span className="ops-muted">暂未开通任何产品</span>
                        ) : (
                          <div className="ops-actions" style={{ gap: 6 }}>
                            {u.products.map(p => (
                              <span
                                key={p.productId}
                                style={{
                                  display: 'inline-flex', alignItems: 'center', gap: 5,
                                  padding: '3px 8px', borderRadius: 999, fontSize: 12,
                                  background: 'rgba(21,22,28,.06)',
                                }}
                              >
                                <code>{p.productCode}</code>
                                <span>{p.productName}</span>
                                <button
                                  type="button"
                                  title={`收回「${p.productName}」`}
                                  disabled={action.busy}
                                  style={{ border: 0, background: 'transparent', cursor: 'pointer', padding: 0, display: 'inline-flex', color: '#b91c1c' }}
                                  onClick={() => {
                                    if (!window.confirm(`确定收回用户 @${u.username} 的「${p.productCode} ${p.productName}」？其分享链接也将同步作废。`)) return
                                    void action.run(async () => {
                                      await revokeShopUserProduct(u.id, p.productId)
                                      setShopUsers(await loadShopUsers())
                                      action.setMessage(`已收回 @${u.username} 的「${p.productCode} ${p.productName}」。`)
                                    })
                                  }}
                                >
                                  <X size={13} />
                                </button>
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      <td>
                        {available.length === 0 ? (
                          <span className="ops-muted">已拥有全部产品</span>
                        ) : (
                          <div className="ops-actions">
                            <select
                              value={chosenId}
                              onChange={e => setGrantPick(prev => ({ ...prev, [u.id]: e.target.value }))}
                              style={{ maxWidth: 220, minHeight: 32, padding: '0 8px', borderRadius: 8, border: '1px solid rgba(0,0,0,.16)' }}
                            >
                              {available.map(c => (
                                <option key={c.id} value={c.id}>{c.productCode} · {c.name}</option>
                              ))}
                            </select>
                            <button
                              type="button"
                              className="btn compact solid"
                              disabled={!chosenId || action.busy}
                              onClick={() => void action.run(async () => {
                                const target = available.find(a => a.id === chosenId)
                                await grantShopUserProduct(u.id, chosenId)
                                setShopUsers(await loadShopUsers())
                                action.setMessage(`已为用户 @${u.username} 开通「${target?.productCode || ''} ${target?.name || ''}」。`)
                              })}
                            >
                              <Plus size={13} />开通
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  )
                })}
                {!pagedUsers.length && (
                  <tr><td colSpan={3} className="ops-muted">暂无符合条件的注册用户。</td></tr>
                )}
              </tbody>
            </table>
          </div>

          {filteredUsers.length > 0 && (
            <div className="ops-actions" style={{ justifyContent: 'space-between', marginTop: 12 }}>
              <span className="ops-muted" style={{ fontSize: 13 }}>
                共 {filteredUsers.length} 位用户 · 第 {safeUserPage} / {userTotalPages} 页
              </span>
              {userTotalPages > 1 && (
                <div className="ops-actions">
                  <button type="button" className="btn compact" disabled={safeUserPage <= 1} onClick={() => setUserPage(p => Math.max(1, p - 1))}>
                    <ChevronLeft size={14} />上一页
                  </button>
                  <button type="button" className="btn compact" disabled={safeUserPage >= userTotalPages} onClick={() => setUserPage(p => Math.min(userTotalPages, p + 1))}>
                    下一页<ChevronRight size={14} />
                  </button>
                </div>
              )}
            </div>
          )}
        </Panel>
      )}
    </OpsMain>
  )
}
