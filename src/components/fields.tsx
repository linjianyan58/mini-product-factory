import { useId, useState, type ReactNode } from 'react'
import { ImagePlus, X } from 'lucide-react'
import { imagePattern } from '../core/schema'

export function Field({ label, value, onChange, multi, placeholder, id }: {
  label: string; value: string; onChange: (value: string) => void; multi?: boolean; placeholder?: string; id?: string
}) {
  return <label className="field" id={id}><span>{label}</span>
    {multi ? <textarea rows={3} value={value} placeholder={placeholder} onChange={event => onChange(event.target.value)} /> :
      <input value={value} placeholder={placeholder} onChange={event => onChange(event.target.value)} />}
  </label>
}

export function NumberField({ label, value, onChange, min = -1e9, max = 1e9, step = 'any' }: {
  label: string; value: number; onChange: (value: number) => void; min?: number; max?: number; step?: number | 'any'
}) {
  const id = useId()
  const [draft, setDraft] = useState<string | null>(null)
  return <label className="field" htmlFor={id}><span>{label}</span>
    <input id={id} type="number" value={draft ?? value} min={min} max={max} step={step} onChange={event => {
      setDraft(event.target.value)
      const number = event.target.valueAsNumber
      if (Number.isFinite(number) && number >= min && number <= max) onChange(number)
    }} onBlur={() => setDraft(null)} />
  </label>
}

export function SelectField({ label, value, choices, onChange, disabled }: {
  label: string; value: string; choices: [string, string][]; onChange: (value: string) => void; disabled?: boolean
}) {
  return <label className="field"><span>{label}</span><select value={value} disabled={disabled} onChange={event => onChange(event.target.value)}>
    {choices.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
  </select></label>
}

export function ImageField({ label, value, onChange, id }: {
  label: string; value: string; onChange: (value: string) => void; id?: string
}) {
  const [error, setError] = useState('')
  return <div className="image-field" id={id}>
    <div className="field-label">{label}</div>
    <div className="image-control">
      {imagePattern.test(value) && <img src={value} alt="" />}
      <div className="image-actions">
        <label className="btn compact file-label"><ImagePlus size={16} />{value ? '替换图片' : '上传图片'}
          <input type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/avif" onChange={event => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (!file) return
            setError('')
            if (file.size > 10 * 1024 * 1024) { setError('请选择小于 10 MB 的图片。'); return }
            const reader = new FileReader()
            reader.onerror = () => setError('读取失败，请重试。')
            reader.onload = async () => {
              const data = String(reader.result)
              if (!imagePattern.test(data)) { setError('请选择 PNG、JPEG、WebP、GIF 或 AVIF 图片。'); return }
              const image = new Image()
              image.src = data
              try { await image.decode(); onChange(data) }
              catch { setError('浏览器无法读取这张图片。') }
            }
            reader.readAsDataURL(file)
          }} />
        </label>
        {value && <button type="button" className="icon-btn" aria-label={`移除${label}`} title="移除图片" onClick={() => { setError(''); onChange('') }}><X size={17} /></button>}
      </div>
      <small>PNG、JPG、WebP、GIF 或 AVIF，最大 10 MB</small>
    </div>
    {error && <small className="error-text" role="alert">{error}</small>}
  </div>
}

export function Panel({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return <section className="panel"><header className="panel-head"><h2>{title}</h2>{description && <p>{description}</p>}</header><div className="panel-body">{children}</div></section>
}
