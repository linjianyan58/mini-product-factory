import { buildProductHtml } from '../core/export'
import type { Project } from '../core/project'

type Diagnostics = { faults: string[]; images: { type: string; bytes: number }[]; latestImage?: Blob }
export type PlayerFrame = {
  frame: HTMLIFrameElement; win: Window & typeof globalThis; doc: Document; diagnostics: Diagnostics; close: () => void
}
const diagnosticsScript = `<script>
  window.mpfDiagnostic={faults:[],images:[]};
  addEventListener('error',event=>window.mpfDiagnostic.faults.push(event.message || '资源加载失败'),true);
  addEventListener('unhandledrejection',event=>window.mpfDiagnostic.faults.push(String(event.reason)));
  addEventListener('securitypolicyviolation',event=>window.mpfDiagnostic.faults.push(event.violatedDirective+' '+event.blockedURI));
  const createObjectURL=URL.createObjectURL;
  URL.createObjectURL=function(blob){
    window.mpfDiagnostic.images.push({type:blob.type,bytes:blob.size});
    if(blob.type==='image/png') window.mpfDiagnostic.latestImage=blob;
    return createObjectURL.call(URL,blob);
  };
  addEventListener('click',event=>{
    if(event.target instanceof HTMLAnchorElement && event.target.download) event.preventDefault();
  },true);
</script>`

export async function openPlayerFrame(project: Project, html = buildProductHtml(project)): Promise<PlayerFrame> {
  const frame = document.createElement('iframe')
  frame.title = '本地播放器诊断'
  frame.setAttribute('aria-hidden','true')
  frame.tabIndex = -1
  // This frame only accepts HTML produced by our exporter. Its CSP blocks external resources.
  frame.setAttribute('sandbox','allow-scripts allow-same-origin allow-forms')
  Object.assign(frame.style,{ position:'fixed', left:'-1400px', top:'0', border:'0', width:'390px',height:'760px',pointerEvents:'none' })
  frame.srcdoc = html.replace('</head>',diagnosticsScript + '</head>')
  try {
    await new Promise<void>((resolve,reject) => {
      const timeout = window.setTimeout(() => reject(new Error('渲染播放器超时。')),8000)
      frame.onload = () => { window.clearTimeout(timeout); resolve() }
      document.body.append(frame)
    })
    const win = frame.contentWindow as (PlayerFrame['win'] & { mpfDiagnostic: Diagnostics }) | null
    const doc = frame.contentDocument
    if (!win || !doc || !win.mpfDiagnostic) throw new Error('无法读取播放器诊断结果。')
    return { frame,win,doc,diagnostics:win.mpfDiagnostic,close:() => frame.remove() }
  } catch (error) { frame.remove(); throw error }
}
export async function until(condition: () => boolean, message: string, duration = 3000) {
  for (const tick = Date.now(); Date.now() - tick < duration;) {
    if (condition()) return
    await new Promise(resolve => window.setTimeout(resolve,30))
  }
  throw new Error(message)
}
