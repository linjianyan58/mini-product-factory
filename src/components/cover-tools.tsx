import { useEffect, useId, useRef, useState } from 'react'
import { Clipboard, ImagePlus } from 'lucide-react'
import { coverPromptFor } from '../core/assistant'
import type { Project, ProjectEdit } from '../core/project'
import { modelConfigured, type ApiSettings } from '../services/completion'
import { prepareGeneratedImage, requestCover } from '../services/image-generation'
import { ModelSettings } from './model-settings'

export type ImageModel = { api: ApiSettings; change: (value: ApiSettings) => void; reuseAgnesKey?: () => void }

export function CoverTools({ product, edit, imageModel }: { product: Project; edit: ProjectEdit; imageModel: ImageModel }) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [candidate, setCandidate] = useState('')
  const request = useRef<AbortController>()
  const settings = useRef<HTMLDetailsElement>(null)
  const promptInput = useRef<HTMLTextAreaElement>(null)
  const promptId = useId()
  const cover = useRef(product.info.cover)
  cover.current = product.info.cover
  const prompt = product.coverPrompt ?? ''
  const setPrompt = (coverPrompt: string) => edit(current => ({ ...current, coverPrompt }))
  const setCover = (value: string) => edit(current => ({ ...current, info: { ...current.info, cover: value } }))
  useEffect(() => () => request.current?.abort(), [])

  async function generate() {
    setError('')
    setMessage('')
    if (!modelConfigured(imageModel.api)) {
      if (settings.current) {
        settings.current.open = true
        settings.current.querySelector('input')?.focus()
      }
      return
    }
    const value = prompt.trim()
    if (!value || request.current) return
    const initialCover = product.info.cover
    const controller = new AbortController()
    request.current = controller
    setCandidate('')
    setBusy(true)
    try {
      const data = await prepareGeneratedImage(await requestCover(imageModel.api, value, controller.signal))
      if (controller.signal.aborted) return
      if (cover.current === initialCover) {
        setCover(data)
        setMessage('已将生成的图片设为产品封面。')
      } else {
        setCandidate(data)
        setMessage('生成期间封面已更新。可保留当前封面，或使用这张生成图。')
      }
    } catch (cause) {
      if (!controller.signal.aborted) setError((cause as Error).message)
    } finally {
      if (request.current === controller) { request.current = undefined; setBusy(false) }
    }
  }

  return <div className="cover-tools">
    {prompt || product.coverPrompt !== undefined ? <>
      <div className="field"><label className="field-label" htmlFor={promptId}>封面图片提示词</label>
        <textarea id={promptId} ref={promptInput} value={prompt} rows={4} maxLength={6000}
          onChange={event => setPrompt(event.target.value)} />
      </div>
      <div className="button-row">
        <button type="button" className="btn compact" disabled={!prompt.trim()} onClick={async () => {
          try { await navigator.clipboard.writeText(prompt); setMessage('封面提示词已复制。') }
          catch { promptInput.current?.focus(); promptInput.current?.select(); setMessage('提示词已选中，可直接复制。') }
        }}><Clipboard size={15} />复制封面提示词</button>
        <button type="button" className="btn compact solid" disabled={!prompt.trim() || busy} onClick={generate}>
          <ImagePlus size={16} />{busy ? '正在生成封面…' : product.info.cover ? '生成替换封面' : '生成并插入封面'}
        </button>
        {busy && <button className="btn compact" type="button" onClick={() => request.current?.abort()}>取消生成</button>}
      </div>
      <details className="inline-settings" ref={settings}><summary>图片模型设置</summary>
        <ModelSettings {...imageModel} image />
      </details>
      {candidate && <div className="cover-candidate">
        <img src={candidate} alt="生成的候选封面" />
        <button className="btn compact" type="button" onClick={() => {
          setCover(candidate); setCandidate(''); setMessage('已将生成的图片设为产品封面。')
        }}>使用这张图片</button>
      </div>}
      {message && <p className="model-note muted" role="status">{message}</p>}
      {error && <p className="error-text model-note" role="alert">{error}</p>}
    </> : <div className="button-row"><button className="btn compact" type="button" onClick={() => setPrompt(coverPromptFor(product))}>
      <ImagePlus size={16} />准备封面提示词
    </button></div>}
  </div>
}
