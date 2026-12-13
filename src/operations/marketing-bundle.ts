import { downloadBlob, filename } from '../core/export'
import type { Project } from '../core/project'
import { allCopyAsText, extractPriceNumber } from './marketing'
import { packagingFields } from './marketing-format'
import type { Marketing } from './model'
import { encodedImage, zipArchive } from './zip'

function safeEntryName(raw: string, fallback: string) {
  const clean = raw.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim().replace(/[. ]+$/, '').slice(0, 60)
  return clean || fallback
}

function packagingMarkdown(project: Project, pack: Marketing) {
  const lines = [`# ${pack.name || project.info.name || '未命名商品'} — 营销资料包`, '']
  const price = extractPriceNumber(pack.price)
  if (price) lines.push('## 商品售价', '', `¥${price}`, '')
  for (const [key, label] of Object.entries(packagingFields)) {
    const val = pack[key as keyof typeof packagingFields].trim()
    if (val) lines.push(`## ${label}`, '', val, '')
  }
  return lines.join('\n')
}

export function buildMarketingBundle(project: Project, pack: Marketing) {
  const entries: Array<{ name: string; content: string | Uint8Array }> = []
  const used = new Set<string>()
  const uniqueName = (folder: string, base: string, ext: string) => {
    let candidate = `${folder}${base}.${ext}`
    let i = 2
    while (used.has(candidate)) {
      candidate = `${folder}${base}-${i}.${ext}`
      i += 1
    }
    used.add(candidate)
    return candidate
  }

  entries.push({ name: '00-商品资料与FAQ.md', content: packagingMarkdown(project, pack) })
  used.add('00-商品资料与FAQ.md')

  if (pack.copy.length > 0) {
    const copyDoc = `# 小红书爆款文案合集（共 ${pack.copy.length} 版）\n\n${allCopyAsText(pack)}\n`
    entries.push({ name: `01-小红书爆款文案（${pack.copy.length}版）.md`, content: copyDoc })
    used.add(`01-小红书爆款文案（${pack.copy.length}版）.md`)
  }

  const seenData = new Set<string>()
  const addImage = (label: string, data: string, fallback: string) => {
    if (!data || seenData.has(data)) return
    const decoded = encodedImage(data)
    if (!decoded) return
    seenData.add(data)
    const name = uniqueName('02-图片素材/', safeEntryName(label, fallback), decoded.extension)
    entries.push({ name, content: decoded.bytes })
  }

  pack.assets.forEach((asset, idx) => {
    const prefix = String(idx + 1).padStart(2, '0')
    addImage(`${prefix}-${asset.name || '宣传素材'}`, asset.data, `${prefix}-素材`)
  })
  addImage('商品封面', pack.cover || project.info.cover, '商品封面')
  addImage('商品预览图', pack.preview, '商品预览图')

  return {
    blob: zipArchive(entries),
    fileName: filename(`${pack.name || project.info.name || '未命名商品'}-小红书营销素材包`, 'zip'),
    count: entries.length,
    imageCount: seenData.size,
  }
}

export function downloadMarketingBundle(project: Project, pack: Marketing) {
  const bundle = buildMarketingBundle(project, pack)
  downloadBlob(bundle.blob, bundle.fileName)
  return bundle
}
