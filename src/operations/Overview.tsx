import type { Project } from '../core/project'
import type { Ops } from './model'
import { reportStatus } from './QualityPage'

const date = new Intl.DateTimeFormat('zh-CN', { dateStyle:'medium', timeStyle:'short' })

export function RecentActivity({ products, ops, openTask, openRelease, openReport }: {
  products: Project[]; ops: Ops; openTask: (id: string) => void; openRelease: (id: string) => void; openReport: (id: string) => void
}) {
  const liveProducts = new Map(products.map(product => [product.id, product.info.name || '未命名产品']))
  const entries = [
    ...ops.tasks.filter(item => item.state === 'complete').map(item => ({
      id:item.id, name:item.name, label:'批量任务完成', time:item.createdAt, open:() => openTask(item.id),
    })),
    ...ops.releases.filter(item => liveProducts.has(item.productId)).map(item => ({
      id:item.id, name:item.filename, label:'完成导出', time:item.createdAt, open:() => openRelease(item.productId),
    })),
    ...ops.reports.filter(item => liveProducts.has(item.productId)).map(item => ({
      id:item.id, name:liveProducts.get(item.productId)!, label:'QA '+reportStatus(item), time:item.createdAt, open:() => openReport(item.productId),
    })),
  ].sort((a,b) => b.time.localeCompare(a.time)).slice(0,6)
  if (!entries.length) return null
  return <details className="library-activity">
    <summary>最近生产活动</summary>
    <ul>{entries.map(item => <li key={item.id}>
      <button type="button" onClick={item.open}><strong>{item.name}</strong><span>{item.label}</span>
        <time dateTime={item.time}>{date.format(new Date(item.time))}</time></button>
    </li>)}</ul>
  </details>
}
