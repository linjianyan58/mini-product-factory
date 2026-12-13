import { useEffect, useMemo, useState } from 'react'
import { Check, Copy, Download, FolderDown, Plus, Trash2 } from 'lucide-react'
import { migrateQuiz, type Project } from '../core/project'
import { engineFor, engineIds, type EngineId } from '../core/engines/registry'
import { download, filename } from '../core/export'
import type { Theme } from '../core/schema'
import { availableThemes, importTheme, libraryDefault, type ThemeLibrary } from '../services/themes'
import { undercoverTeaPartyProduct } from '../data/templates/party'
import { lanternProduct } from '../data/templates/story'
import { budgetProduct } from '../data/templates/utility'
import { Field, Panel, SelectField } from '../components/fields'
import { ThemeControls } from '../components/product-fields'
import { ThemeThumbnail } from '../components/theme-thumbnail'
import { Preview } from '../components/preview'

export function ThemeCenter({ library, update, status }: {
  library: ThemeLibrary; update: (change: (previous: ThemeLibrary) => ThemeLibrary) => void; status: string
}) {
  const themes = availableThemes(library)
  const [currentId, setCurrentId] = useState(library.defaultId)
  const current = themes.find(theme => theme.id === currentId) ?? libraryDefault(library)
  const [draft, setDraft] = useState<Theme>()
  const editing = draft?.id === current.id ? draft : current
  const builtin = !library.custom.some(theme => theme.id === current.id)
  const [engine, setEngine] = useState<EngineId>('quiz')
  const [mode, setMode] = useState<'phone' | 'desktop'>('phone')
  const [quiz, setQuiz] = useState<Project>()
  const [message, setMessage] = useState('')
  useEffect(() => {
    let active = true
    import('../data/demo').then(module => { if (active) setQuiz(migrateQuiz(module.sampleProduct())) })
    return () => { active = false }
  }, [])
  const base = useMemo(() => engine === 'utility' ? budgetProduct() : engine === 'story' ? lanternProduct() : engine === 'party' ? undercoverTeaPartyProduct() : quiz, [engine, quiz])
  const preview = base ? { ...base, theme: editing } : undefined
  const save = (theme: Theme) => {
    update(previous => ({ ...previous, custom: [...previous.custom.filter(item => item.id !== theme.id), theme] }))
    setCurrentId(theme.id)
    setDraft(undefined)
  }
  const copy = (source: Theme, name: string) => save({ ...structuredClone(source), id: crypto.randomUUID(), name })
  const writable = status !== 'loading' && status !== 'unavailable'
  return <main className="dashboard library-screen">
    <header className="dash-header">
      <div><h1>视觉主题</h1><p>管理可以在测试、剧情和工具中复用的主题。</p></div>
      <div className="button-row">
        <label className="btn file-label"><FolderDown size={17} />导入主题<input aria-label="导入主题" type="file" accept=".json,application/json" disabled={!writable}
          onChange={async event => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (!file) return
            try { const theme = await importTheme(file); save({ ...theme, id: crypto.randomUUID() }); setMessage('主题已导入。') }
            catch (error) { setMessage((error as Error).message) }
          }} /></label>
        <button type="button" className="btn solid" disabled={!writable} onClick={() => copy(libraryDefault(library), '未命名主题')}><Plus size={17} />新建主题</button>
      </div>
    </header>
    {message && <p className="library-status" role="status">{message}</p>}
    {status === 'failed' && <p className="library-status error-text">保存失败。<button type="button" className="btn compact" onClick={() => update(value => value)}>重试</button></p>}
    {status === 'unavailable' && <p className="library-status error-text">主题库目前无法读取。</p>}
    <div className="theme-library">
      <aside className="library-list" aria-label="主题库">
        {themes.map(theme => <button className="library-option" aria-pressed={current.id === theme.id}
          type="button" key={theme.id} onClick={() => { setCurrentId(theme.id); setDraft(undefined); setMessage('') }}>
          {base && <ThemeThumbnail product={base} theme={theme} />}
          <strong>{theme.name}</strong>{theme.id === library.defaultId && <small><Check size={13} />默认</small>}
        </button>)}
      </aside>
      <div className="library-edit">
        <Panel title={current.name} description={builtin ? '修改内置主题后可另存为自定义主题。' : '已交付的产品保留应用时的主题快照。'}>
          <Field label="主题名称" value={editing.name} onChange={name => setDraft({ ...editing, name })} />
          <div className="button-row">
            <button type="button" className="btn compact solid" disabled={!writable || !editing.name.trim() || !draft} onClick={() => builtin
              ? copy(editing, editing.name === current.name ? editing.name + '（自定义）' : editing.name) : save(editing)}>{builtin ? '另存为主题' : '保存主题'}</button>
            <button type="button" className="btn compact" disabled={!writable} onClick={() => copy(editing, editing.name + '（副本）')}><Copy size={14} />复制</button>
            <button type="button" className="btn compact" onClick={() => download(JSON.stringify(editing,null,2), 'application/json', filename(editing.name,'json'))}><Download size={14} />导出主题</button>
            <button type="button" className="btn compact" disabled={!writable || current.id === library.defaultId} onClick={() =>
              update(previous => ({ ...previous, defaultId: current.id }))}>设为默认</button>
            {!builtin && <button type="button" className="icon-btn danger" aria-label="删除主题" disabled={!writable} onClick={() => {
              if (!window.confirm(`确定删除「${current.name}」？`)) return
              update(previous => ({ defaultId: previous.defaultId === current.id ? 'modern' : previous.defaultId,
                custom: previous.custom.filter(item => item.id !== current.id) }))
              setDraft(undefined)
            }}><Trash2 size={16} /></button>}
          </div>
        </Panel>
        <ThemeControls theme={editing} change={updateTheme => setDraft(updateTheme(editing))} />
      </div>
      <div className="library-preview">
        <SelectField label="预览引擎" value={engine} choices={engineIds.map(id => [id,engineFor(id).name])} onChange={value => setEngine(value as EngineId)} />
        {preview && <Preview key={engine} product={preview} mode={mode} setMode={setMode} pages />}
      </div>
    </div>
  </main>
}
