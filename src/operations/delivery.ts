import { buildProductHtml, filename, localDataUrl } from '../core/export'
import type { Project } from '../core/project'
import { hostedStorage, readServerReleasePayload } from '../services/server-workspace'
import { copyAsText, defaultFaqFor, emptyMarketing, extractPriceNumber } from './marketing'
import { now, recordId, type Marketing, type Release, type Report, type Snapshot } from './model'
import { fingerprint, fullCheck, sha256 } from './quality-lab'
import { encodedImage, zipArchive } from './zip'

const utf8Bytes = (value: string) => new TextEncoder().encode(value).byteLength

export type PackagePreviewEntry = { path: string; label: string; bytes: number }

export function snapshot(product: Project, name: string, notes: string): Snapshot {
  const date = now()
  return { ...recordId(),productId:product.id,name:name.trim() || '发布 ' + date.slice(0,16).replace('T',' '),
    notes:notes.trim(),createdAt:date,snapshot:structuredClone(product) }
}
function packageParts(product: Project, packageData?: Marketing) {
  const pack = packageData ?? emptyMarketing(product)
  const cover = encodedImage(pack.cover || product.info.cover)
  const preview = encodedImage(pack.preview)
  const images = pack.assets.map((asset,index) => {
    const image = encodedImage(asset.data)
    return image && {
      name:'宣传图片/'+filename((index+1)+'-'+asset.name,image.extension),
      label:`宣传配图 #${index + 1}${asset.name ? `（${asset.name}）` : ''}`,
      content:image.bytes,
    }
  }).filter(item => item !== undefined)
  if (preview) images.unshift({ name:'宣传图片/商品预览.'+preview.extension, label:'商品预览图', content:preview.bytes })
  if (cover) images.unshift({ name:'商品封面.'+cover.extension, label:'商品主封面图', content:cover.bytes })
  return { pack,cover,images }
}
function textFile(name: string, ...parts: string[]) {
  return { name,content:parts.filter(part => part.trim()).join('\n\n') }
}
function packageTextDocs(product: Project, pack: Marketing, report?: Report, version?: Snapshot) {
  const price = extractPriceNumber(pack.price)
  return [
    {
      ...textFile('销售文案.txt', pack.name, pack.subtitle, price ? `商品售价：¥${price}` : '', pack.introduction, pack.selling, pack.scenarios, ...pack.copy.map(copyAsText)),
      label: '商品资料与小红书文案合集',
    },
    {
      ...textFile('使用说明.txt', pack.name, pack.delivery, pack.instructions || product.info.instructions, pack.notices),
      label: '买家交付与使用说明',
    },
    {
      ...textFile('售后 FAQ.txt', pack.faq.trim() || defaultFaqFor(product)),
      label: '常见售后问答',
    },
    {
      ...textFile('产品配置.json', JSON.stringify(product, null, 2)),
      label: '产品可编辑配置源码',
    },
    {
      ...textFile('QA 报告.json', JSON.stringify(report ?? { status: '待绑定本次导出时的 QA 报告' }, null, 2)),
      label: '自动化质检报告存档',
    },
    {
      ...textFile('版本信息.json', JSON.stringify({
        schemaVersion: 1, productId: product.id, engine: product.engineId,
        versionId: version?.id ?? 'preview', version: version?.name ?? '当前编辑内容',
        notes: version?.notes ?? '', createdAt: version?.createdAt ?? product.updatedAt,
        reportId: report?.id ?? '', projectFingerprint: report?.projectFingerprint ?? '',
      }, null, 2)),
      label: '版本快照与指纹元数据',
    },
  ]
}
export function packagePreview(product: Project, packageData?: Marketing) {
  const { pack,cover,images } = packageParts(product,packageData)
  const htmlBytes = utf8Bytes(buildProductHtml(product))
  const buyerPath = '买家/'+filename(product.info.name,'html')
  const docs = packageTextDocs(product, pack)
  const entries: PackagePreviewEntry[] = [
    { path: buyerPath, label: '买家独立离线网页（可直接打开游玩）', bytes: htmlBytes },
    ...images.map(item => ({ path: item.name, label: item.label, bytes: item.content.byteLength })),
    ...docs.map(doc => ({ path: doc.name, label: doc.label, bytes: utf8Bytes(doc.content) })),
  ]
  const totalBytes = entries.reduce((sum, item) => sum + item.bytes, 0)
  const files = entries.map(entry => entry.path)
  const warnings = [
    htmlBytes > 20 * 1024 * 1024 && '买家 HTML 超过 20 MB，建议确认内嵌资源大小和目标设备体验。',
    !cover && '还未添加商品封面。',
    !images.some(item => item.name.startsWith('宣传图片/')) && '还未添加商品预览或宣传图。',
    !packageData?.copy.length && '还未添加小红书文案版本，文案文件将使用已填写的商品资料。',
    !packageData?.faq?.trim() && '未填写自定义售后 FAQ，导出时将自动生成默认售后 FAQ。',
  ].filter((warning): warning is string => Boolean(warning))
  return { files, entries, warnings, htmlBytes, totalBytes }
}
export function sellerPackage(version: Snapshot, report: Report, html: string, packageData?: Marketing) {
  const product = version.snapshot
  const { pack,images } = packageParts(product,packageData)
  return zipArchive([
    { name:'买家/'+filename(product.info.name,'html'),content:html },
    ...images.map(({ name, content }) => ({ name, content })),
    ...packageTextDocs(product, pack, report, version).map(({ name, content }) => ({ name, content })),
  ])
}
export async function deliver(version: Snapshot, report: Report, kind: Release['kind'], packageData?: Marketing) {
  if (report.productId !== version.productId || !fullCheck(report) || report.projectFingerprint !== await fingerprint(version.snapshot)) {
    throw new Error('该版本未通过 QA。请修复报告中的阻断项。')
  }
  const product = version.snapshot
  const html = buildProductHtml(product)
  const name = filename(product.info.name,kind === 'package' ? 'zip' : 'html')
  const blob = kind === 'package' ? sellerPackage(version,report,html,packageData) : new Blob([html],{ type:'text/html;charset=utf-8' })
  if (!blob.size) throw new Error('未生成有效的交付文件。')
  const [hash,archive] = await Promise.all([sha256(blob),kind === 'package' ? localDataUrl(blob) : undefined])
  const record: Release = { ...recordId(),productId:product.id,versionId:version.id,reportId:report.id,createdAt:now(),
    filename:name,html,bytes:blob.size,sha256:hash,kind,archive }
  return { record,blob }
}
export async function recoverRelease(release: Release) {
  let html = release.html
  let archive = release.archive
  if (hostedStorage && (release.kind === 'package' ? !archive : !html)) {
    const payload = await readServerReleasePayload(release.id)
    html = payload.html
    archive = payload.archive
  }
  const blob = release.kind === 'package' && archive ? await (await fetch(archive)).blob() :
    new Blob([html],{ type:'text/html;charset=utf-8' })
  if (blob.size !== release.bytes || await sha256(blob) !== release.sha256) throw new Error('文件完整性校验失败，请从历史版本重新构建。')
  return blob
}
