import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Eye, Monitor, RotateCcw, Smartphone, Zap } from 'lucide-react'
import { buildProductHtml } from '../core/export'
import type { Project } from '../core/project'

export function Preview({ product, mode, setMode, pages = false }: { product: Project; mode: 'phone' | 'desktop'; setMode: (mode: 'phone' | 'desktop') => void; pages?: boolean }) {
  const [snapshot, setSnapshot] = useState(product)
  const [desktopScale, setDesktopScale] = useState(1)
  const frame = useRef<HTMLIFrameElement>(null)
  const viewport = useRef<HTMLDivElement>(null)
  const source = useMemo(() => buildProductHtml(snapshot), [snapshot])
  useEffect(() => {
    const timer = window.setTimeout(() => setSnapshot(product), 200)
    return () => clearTimeout(timer)
  }, [product.info, product.config, product.theme, product.engineId])
  useEffect(() => {
    if (mode !== 'desktop' || !viewport.current) return
    const observer = new ResizeObserver(([entry]) => setDesktopScale(Math.min(1, entry.contentRect.width / 1024)))
    observer.observe(viewport.current)
    return () => observer.disconnect()
  }, [mode])
  const send = (type: 'reset' | 'content' | 'choice' | 'result') => frame.current?.contentWindow?.postMessage(`mpf:${type}`, '*')
  return <aside className="preview" id="live-preview" aria-label="实时预览">
    <div className="preview-bar"><h2><Eye size={17} />实时预览</h2><div className="device-tabs" aria-label="预览设备">
      <button className="icon-btn" type="button" title="手机预览" aria-label="手机预览" aria-pressed={mode === 'phone'} onClick={() => setMode('phone')}><Smartphone size={17} /></button>
      <button className="icon-btn" type="button" title="桌面预览" aria-label="桌面预览" aria-pressed={mode === 'desktop'} onClick={() => setMode('desktop')}><Monitor size={17} /></button>
    </div></div>
    <div className="preview-stage">
      <div className={`device device-${mode}`}>
        {mode === 'phone' ? <span className="device-notch" aria-hidden="true" /> : <div className="window-bar" aria-hidden="true"><i /><i /><i /></div>}
        <div className="device-viewport" ref={viewport} style={{ '--preview-scale': desktopScale } as CSSProperties}>
          <iframe ref={frame} title="可交互产品预览" sandbox="allow-scripts allow-downloads allow-forms" srcDoc={source} />
        </div>
      </div>
      <div className="preview-actions">{product.engineId === 'custom' ? <>
        <button className="btn compact" type="button" onClick={() => send('reset')}>开始页</button>
        <button className="btn compact" type="button" onClick={() => send('choice')}>过程页</button>
        <button className="btn compact" type="button" onClick={() => send('result')}>结果页</button>
        <button className="btn compact" type="button" onClick={() => send('content')}>规则页</button>
      </> : pages ? <>
        <button className="btn compact" type="button" onClick={() => send('reset')}>首页</button>
        <button className="btn compact" type="button" onClick={() => send('content')}>内容</button>
        <button className="btn compact" type="button" onClick={() => send('choice')}>交互</button>
        <button className="btn compact" type="button" onClick={() => send('result')}>结果</button>
      </> : <>
        <button className="btn compact" type="button" onClick={() => send('reset')}><RotateCcw size={15} />重新开始</button>
        <button className="btn compact" type="button" onClick={() => send('result')}><Zap size={15} />快速看结果</button>
      </>}</div>
      <p className="preview-note">预览使用真实产品交互</p>
    </div>
  </aside>
}
