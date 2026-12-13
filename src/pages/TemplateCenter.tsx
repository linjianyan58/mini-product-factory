import { useEffect, useState } from 'react'
import { ArrowUpRight, Copy, Download, FolderDown, Trash2 } from 'lucide-react'
import { engineFor, engineIds } from '../core/engines/registry'
import type { Project } from '../core/project'
import { download, filename } from '../core/export'
import { checkProject } from '../core/qa'
import { builtInTemplates, newTemplate, parseTemplate, type Template } from '../services/templates'
import { Field, Panel, SelectField } from '../components/fields'
import { Preview } from '../components/preview'

export function TemplateCenter({ custom, update, create, editTemplate, status }: {
  custom: Template[]; update: (transform: (items: Template[]) => Template[]) => void;
  create: (project: Project) => void; editTemplate: (id: string) => void; status: string
}) {
  const [builtins, setBuiltins] = useState<Template[]>([])
  const [selected, setSelected] = useState('')
  const [engine, setEngine] = useState('')
  const [category, setCategory] = useState('')
  const [message, setMessage] = useState('')
  const [mode, setMode] = useState<'phone'|'desktop'>('phone')
  const [metadata, setMetadata] = useState<Template>()
  useEffect(() => {
    let active = true
    builtInTemplates().then(items => { if (active) setBuiltins(items) },
      () => { if (active) setMessage('内置模板读取失败。') })
    return () => { active = false }
  }, [])
  const templates = [...builtins, ...custom]
  const list = templates.filter(item => (!engine || item.project.engineId === engine) && (!category || item.category === category))
  const current = list.find(item => item.id === selected) ?? list[0]
  const info = current && (metadata?.id === current.id ? metadata : current)
  const writable = status !== 'loading' && status !== 'unavailable'
  const editable = current && custom.some(item => item.id === current.id)
  function save(item: Template) {
    update(items => [...items.filter(record => record.id !== item.id), item])
    setSelected(item.id)
    setMetadata(undefined)
  }
  function selectCustom(item: Template) {
    setEngine('')
    setCategory('')
    save(item)
  }

  return <main className="dashboard library-screen">
    <header className="dash-header"><div><h1>产品模板</h1><p>用一套完整配置开始，再替换内容和主题。</p></div>
      <label className="btn file-label"><FolderDown size={17} />导入模板<input aria-label="导入模板" type="file" accept=".json,application/json" disabled={!writable}
        onChange={async event => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (!file) return
          try {
            const imported = parseTemplate(JSON.parse(await file.text()))
            const issues = await checkProject(imported.project)
            const error = issues.find(issue => issue.level === 'error')
            if (error) throw new Error(error.message)
            selectCustom({ ...imported, id: crypto.randomUUID() })
            setMessage('模板已导入。')
          } catch (error) { setMessage((error as Error).message) }
        }} /></label>
    </header>
    {message && <p className="library-status" role="status">{message}</p>}
    {status === 'failed' && <p className="library-status error-text">保存失败。<button type="button" className="btn compact" onClick={() => update(items => items)}>重试</button></p>}
    {status === 'unavailable' && <p className="library-status error-text">模板库目前无法读取。</p>}
    <div className="library-filters form-grid">
      <SelectField label="引擎筛选" value={engine} choices={ [['','所有引擎'], ...engineIds.map((key): [string,string] => [key,engineFor(key).name])] } onChange={setEngine} />
      <SelectField label="类别筛选" value={category} choices={ [['','所有类别'], ...[...new Set(templates.map(item => item.category))].map((key): [string,string] => [key,key])] } onChange={setCategory} />
    </div>
    <div className="theme-library template-library">
      <aside className="library-list" aria-label="模板列表">{list.map(item => <button type="button" key={item.id} aria-pressed={current?.id === item.id}
        className="template-option library-option" onClick={() => { setSelected(item.id); setMetadata(undefined); setMessage('') }}>
        <strong>{item.name}</strong><small>{engineFor(item.project.engineId).name}</small>
      </button>)}</aside>
      {current && info ? <>
        <div className="library-edit">
          <Panel title={current.name} description={current.category + ' · ' + engineFor(current.project.engineId).name}>
            <p className="copy-text">{current.description}</p>
            <p className="muted">{engineFor(current.project.engineId).summary(current.project.config)} · {current.project.theme.name}</p>
            <div className="button-row">
              <button type="button" className="btn solid" onClick={() => create(current.project)}><ArrowUpRight size={17} />使用模板创建</button>
              <button type="button" className="btn compact" disabled={!writable} onClick={() => selectCustom({ ...newTemplate(current.project, current.name + '（副本）'),
                description: current.description, category: current.category })}><Copy size={15} />复制模板</button>
              <button type="button" className="btn compact" onClick={() => download(JSON.stringify(current,null,2), 'application/json', filename(current.name,'json'))}><Download size={15} />导出模板</button>
            </div>
          </Panel>
          {editable && <Panel title="编辑模板">
            <Field label="模板名称" value={info.name} onChange={name => setMetadata({ ...info, name })} />
            <Field label="模板类别" value={info.category} onChange={category => setMetadata({ ...info, category })} />
            <Field label="模板介绍" value={info.description} multi onChange={description => setMetadata({ ...info, description })} />
            <div className="button-row">
              <button type="button" className="btn compact solid" disabled={!writable || !metadata || !metadata.name.trim() || !metadata.category.trim()} onClick={() => save(info)}>保存模板资料</button>
              <button type="button" className="btn compact" disabled={!writable} onClick={() => editTemplate(current.id)}>编辑模板配置</button>
              <button type="button" className="icon-btn danger" disabled={!writable} aria-label="删除模板" onClick={() => {
                if (window.confirm(`确定删除「${current.name}」模板？`)) update(items => items.filter(item => item.id !== current.id))
              }}><Trash2 size={16} /></button>
            </div>
          </Panel>}
        </div>
        <div className="library-preview"><Preview key={current.id} product={current.project} mode={mode} setMode={setMode} pages /></div>
      </> : <p className="empty-list">目前没有符合筛选条件的模板。</p>}
    </div>
  </main>
}
