import { useState, type ReactNode } from 'react'
import { SelectField } from '../components/fields'
import type { ProductSummary } from '../core/project'
import type { Theme } from '../core/schema'

export const engineNames = { quiz:'互动测验', story:'互动剧情', utility:'实用工具', party:'聚会游戏', custom:'空白模板' }
export const themeChoices = (themes: Theme[]): [string, string][] => themes.map(theme => [theme.id, theme.name])
export const messageOf = (error: unknown) => error instanceof Error ? error.message : String(error)

export function OpsMain({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return <main className="ops-main"><header className="ops-heading"><h1>{title}</h1><p>{subtitle}</p></header>{children}</main>
}
export function Alert({ message }: { message: string }) {
  if (!message) return null
  const tone = /失败|错误|无法|未通过|无效|请先|请检查|不能|冲突/.test(message) ? 'error' :
    /^(已完成|已保存|已导出|已复制|已删除|已恢复|已归档|选中产品已|已生成|已应用|已更新|已填充|已加入|已创建|已导入|已上架|已一键上架|已上传|已为用户|已收回|已确认|已驳回)/.test(message) ? 'success' : 'info'
  return <p className="ops-alert" data-tone={tone} role="status">{message}</p>
}
export function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
  return <label className="ops-toggle"><input type="checkbox" checked={checked} onChange={event => onChange(event.target.checked)} /> {label}</label>
}
export function useAction() {
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  async function run(task: () => unknown | Promise<unknown>) {
    setMessage('')
    setBusy(true)
    try { await task() } catch (error) { setMessage(messageOf(error)) }
    finally { setBusy(false) }
  }
  return { message, setMessage, busy, run }
}
export function requireSaved(saved: boolean, detail?: string) {
  if (!saved) throw new Error(detail?.trim() || '保存失败。请检查服务器连接，重试后再继续。')
}
export function ProductSelect({ products, value, onChange }: { products: ProductSummary[]; value: string; onChange: (id: string) => void }) {
  return <SelectField label="产品" value={value} onChange={onChange}
    choices={products.length ? products.map(product => [product.id, product.info.name || '未命名产品']) : [['','暂无产品']]} />
}
export async function copyText(value: string) { await navigator.clipboard.writeText(value) }
