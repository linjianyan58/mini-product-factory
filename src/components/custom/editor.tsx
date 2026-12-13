import { useState } from 'react'
import { Clipboard, FileCode2, RotateCcw, Upload } from 'lucide-react'
import { detectCustomPages } from '../../core/engines/custom/check'
import { customCategories, customCategoryNames, defaultCustomHtml, type CustomCategory, type CustomConfig } from '../../core/engines/custom/schema'
import { Panel, SelectField } from '../fields'

type Props = {
  config: CustomConfig
  edit: (update: (config: CustomConfig) => CustomConfig) => void
}

const aiSpecSnippet = `请为「怪有用桌游社」生成单个离线可运行的 .html 文件（CSS/JS/SVG 全部内联，体积 ≤ 3MB，不含外部 CDN 或字体，不使用 alert/prompt）：
1. 移动端优先（viewport width=device-width, initial-scale=1，320px 不溢出）。
2. 为关键页面加标记：data-gyy-page="start"（必需）、"play"、"result"（测试类必需）、"rules"（可选）。
3. 暴露 window.GYY = { goto(page) {}, demo() {} } 供自动截图切换页面。
4. 本地存储 key 以 gyy_<产品ID>_ 开头。
5. 可直接调用工厂注入的 window.MPF：
   - MPF.config（含 info / live）
   - MPF.track('start' | 'complete', { resultId })
   - MPF.mountAnnouncement(domEl)
   - MPF.room.{ create, join, send, setState, onState, leave, qrSvg }（断网自动降级单机）`

export function CustomHtmlEditor({ config, edit }: Props) {
  const [notice, setNotice] = useState('')
  const pages = detectCustomPages(config.html || '')
  const bytes = new TextEncoder().encode(config.html || '').length
  const sizeLabel = bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(2)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`

  async function uploadHtml(file: File) {
    setNotice('')
    if (file.size > 4.2 * 1024 * 1024) {
      setNotice('HTML 文件超过 4 MB 上限，请压缩图片后再上传。')
      return
    }
    const text = await file.text()
    edit(current => ({ ...current, html: text }))
    setNotice(`已载入文件：${file.name}（${(file.size / 1024).toFixed(1)} KB），自动保存后生效。`)
  }

  return <>
    <Panel title="自定义 HTML 代码" description="直接粘贴整份单文件 HTML，或上传本地 .html 文件。保存后自动记录版本并可随时回滚。">
      <div className="form-grid">
        <SelectField
          label="产品类别（影响 QA 必填检查）"
          value={config.category}
          choices={customCategories.map(c => [c, customCategoryNames[c]])}
          onChange={value => edit(current => ({ ...current, category: value as CustomCategory }))}
        />
        <div className="field">
          <span>当前体积与页面标记</span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, paddingTop: 6, fontSize: 12 }}>
            <span className="pill">{sizeLabel}</span>
            <span className="pill">{pages.start ? '✓ start' : '✕ 缺 start'}</span>
            <span className="pill">{pages.play ? '✓ play' : '○ play'}</span>
            <span className="pill">{pages.result ? '✓ result' : config.category === 'quiz' ? '✕ 缺 result' : '○ result'}</span>
            <span className="pill">{pages.rules ? '✓ rules' : '○ rules'}</span>
            <span className="pill">{pages.hasGyy ? '✓ window.GYY' : '○ window.GYY'}</span>
          </div>
        </div>
      </div>

      <div className="button-row" style={{ flexWrap: 'wrap', marginBottom: 10 }}>
        <label className="btn compact solid file-label">
          <Upload size={15} />上传 .html 文件
          <input
            type="file"
            accept=".html,.htm,text/html"
            onChange={event => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file) void uploadHtml(file)
            }}
          />
        </label>
        <button
          type="button"
          className="btn compact"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(aiSpecSnippet)
              setNotice('已复制自定义 HTML 规范提示词，可直接发给 AI 写代码。')
            } catch {
              setNotice('复制失败，请手动复制下方示例规范。')
            }
          }}
        ><Clipboard size={15} />复制 AI 开发规范</button>
        <button
          type="button"
          className="btn compact"
          onClick={() => {
            if (!config.html.trim() || window.confirm('确定用标准示例 HTML 替换当前代码？')) {
              edit(current => ({ ...current, html: defaultCustomHtml }))
              setNotice('已载入标准空白示例 HTML。')
            }
          }}
        ><RotateCcw size={15} />载入标准示例</button>
      </div>

      {notice && <p className="muted" role="status" style={{ marginBottom: 8 }}>{notice}</p>}

      <label className="field">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><FileCode2 size={15} />完整单文件 HTML 源码</span>
        <textarea
          rows={20}
          spellCheck={false}
          value={config.html}
          placeholder="粘贴完整的 <!doctype html>...</html> 单文件代码"
          style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: 12.5, lineHeight: 1.5 }}
          onChange={event => edit(current => ({ ...current, html: event.target.value }))}
        />
      </label>
    </Panel>

    <Panel title="可用运行时接口（导出自动注入）" description="无需手写服务器地址，工厂会在导出和预览时自动注入 window.MPF。">
      <pre style={{ margin: 0, padding: 12, borderRadius: 8, background: 'var(--quiet)', fontSize: 12, overflowX: 'auto' }}>{`window.MPF = {
  config,                         // { info, config, live }
  track('open'|'start'|'complete', { resultId }),
  mountAnnouncement(containerEl), // 挂载线上公告条
  online,                         // 是否具备联机能力
  room: { create, join, send, setState, onState, leave, qrSvg }
}`}</pre>
    </Panel>
  </>
}
