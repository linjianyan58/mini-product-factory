import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { ClipboardCheck, Eye, FileText, Images, Package, Palette } from 'lucide-react'
import { missingImageSlots, recommendedImageSlots } from '../core/image-slots'
import type { Project, ProjectEdit } from '../core/project'
import type { Theme } from '../core/schema'
import type { Issue, Section } from '../core/validation'
import type { ApiSettings } from '../services/completion'
import { engineEditors, type EditorSection } from '../components/engine-editors'
import { BasicEditor, ThemeEditor } from '../components/product-fields'
import type { ImageModel } from '../components/cover-tools'
import { ImageBatch } from '../components/image-batch'
import { Preview } from '../components/preview'
import { Quality } from '../components/quality'

const infoSection: EditorSection =
  { id: 'info', label: '基础信息', icon: FileText, description: '设置产品资料，以及介绍页和结果页上的文案。' },
  endSections: EditorSection[] = [
  { id: 'theme', label: '视觉主题', icon: Palette, description: '设置测试的配色、排版和图片，实时查看效果。' },
  { id: 'export', label: '测试与导出', icon: ClipboardCheck, description: '检查配置、模拟答题，再导出离线产品或 JSON 备份。' },
]

export type EditorLocation = { section: Section; target?: string; stamp?: number; preview?: boolean }

export function ProductEditor({ product, edit, location, navigate, onExport, themes, imageModel, textApi, delivery }: {
  product: Project; edit: ProjectEdit;
  location: EditorLocation; navigate: (location: EditorLocation) => void; onExport?: () => Promise<{ blob: Blob; filename: string; bytes?: number } | void>; themes: Theme[]; imageModel: ImageModel; textApi?: ApiSettings
  delivery?: ReactNode
}) {
  const [mode, setMode] = useState<'phone' | 'desktop'>('phone')
  const [previewSetting, setPreviewSetting] = useState<boolean | undefined>(location.preview)
  const editor = engineEditors[product.engineId]
  const sections = [infoSection, ...editor.sections, ...endSections]
  if (delivery) sections.push({ id:'delivery',label:'版本与交付',icon:Package,description:'比较历史版本、导出买家文件与卖家素材包。' })
  const current = sections.find(section => section.id === location.section) ?? infoSection
  const previewVisible = previewSetting ?? !current.expanded
  const missingImages = useMemo(() => missingImageSlots(product), [product])
  const recommendedImages = useMemo(() => recommendedImageSlots(product), [product])
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const scroll = document.querySelector('.editor-main')
      if (location.preview && window.matchMedia('(max-width:780px)').matches) {
        document.getElementById('live-preview')?.scrollIntoView({ block: 'start' })
      } else if (location.target) {
        const field = scroll?.querySelector<HTMLElement>(`[id="${CSS.escape(location.target)}"]`)
        field?.scrollIntoView({ block: 'start' })
        const control = field?.querySelector<HTMLElement>('input:not([type=file]), textarea, select') ??
          field?.querySelector<HTMLElement>('button, input')
        control?.focus({ preventScroll: true })
      } else {
        scroll?.scrollTo(0,0)
        if (window.matchMedia('(max-width:780px)').matches && location.stamp) scroll?.scrollIntoView({ block: 'start' })
      }
    }, 0)
    return () => clearTimeout(timer)
  }, [location])
  const openIssue = (issue: Issue) => navigate({ section: issue.section, target: issue.target, stamp: Date.now() })
  const args = { product, edit, section: current.id, target: location.target }
  const panel = current.id === 'info' ? <BasicEditor {...args} imageModel={imageModel} /> :
    current.id === 'theme' ? <ThemeEditor {...args} presets={themes} /> :
    current.id === 'export' ? <Quality product={product} openIssue={openIssue} onExport={onExport}>{editor.simulation?.(product)}</Quality> :
    current.id === 'delivery' ? delivery :
    editor.render(args)
  return <main className={`workbench ${mode === 'desktop' ? 'wide-preview' : ''} ${previewVisible ? '' : 'expanded-workbench'}`}>
    <div className="workbench-tabs">
      <nav aria-label="产品配置">{sections.map(({ id, label, icon: Icon }) => <button type="button" key={id}
        aria-current={current.id === id ? 'page' : undefined}
        onClick={() => navigate({ section: id })}><Icon size={15} aria-hidden="true" /><span>{label}</span></button>)}</nav>
      <button className="btn compact workbench-preview-toggle" type="button" aria-pressed={previewVisible}
        aria-controls={previewVisible ? 'live-preview' : undefined} onClick={() => setPreviewSetting(!previewVisible)}>
        <Eye size={16} aria-hidden="true" />{previewVisible ? '隐藏预览' : '显示预览'}
      </button>
    </div>
    <section className="editor-main" aria-labelledby="editor-heading">
      <header className="editor-heading"><h1 id="editor-heading">{current.label}</h1><p>{current.description}</p>
        {previewVisible && <a className="mobile-preview-link" href="#live-preview"><Eye size={15} aria-hidden="true" />查看实时预览</a>}
      </header>
      <ImageBatch product={product} edit={edit} imageModel={imageModel} textApi={textApi} visible={current.id === 'info'} />
      {current.id !== 'info' && missingImages.length > 0 && (
        <div className="editor-image-hint">
          <Images size={16} aria-hidden="true" />
          <span>当前还有 {missingImages.length} 个图片位为空（推荐补 {recommendedImages.length} 张 · 纯文字也可直接导出）</span>
          <button type="button" className="btn compact" onClick={() => navigate({ section: 'info', stamp: Date.now() })}>
            前往一键补图
          </button>
        </div>
      )}
      <div className="editor-panels" key={`${location.section}-${location.stamp ?? ''}`}>{panel}</div>
    </section>
    {previewVisible && <Preview product={product} mode={mode} setMode={setMode} />}
  </main>
}
