import { useState } from 'react'
import { Field, Panel, SelectField } from '../components/fields'
import type { Project } from '../core/project'
import { modelConfigured, requestConfiguration, type ApiSettings } from '../services/completion'
import { differences, type Difference } from './diff'
import { optimizationPrompt, optimizationTargets, proposeOptimization } from './optimization'
import { Alert, copyText, OpsMain, ProductSelect, useAction } from './ui'

export function Changes({ items }: { items: Difference[] }) {
  return items.length ? <div className="ops-diff">{items.map((item,index) => <section key={index}>
    <strong>{item.field}</strong><div><p><small>原内容</small>{item.before}</p><p><small>修改后</small>{item.after}</p></div>
  </section>)}</div> : <p className="ops-muted">没有字段变化。</p>
}
export function OptimizationPage({ projects, api, accept, full, initialId, findings }: {
  projects: Project[]; api: ApiSettings; accept: (next: Project, base: Project) => void; full: () => void
  initialId: string; findings: string
}) {
  const [id,setId] = useState(initialId)
  const [targetKey,setTarget] = useState('')
  const [brief,setBrief] = useState(findings ? '请结合以下 QA 发现，修改本次选定的字段：\n' + findings : '')
  const [raw,setRaw] = useState('')
  const [proposal,setProposal] = useState<{ from: Project; to: Project; scope:string; prompt:string; changes: Difference[]; issues: string[] }>()
  const action = useAction()
  const product = projects.find(item => item.id === id) ?? projects[0]
  const targets = product ? optimizationTargets(product) : []
  const target = targets.find(entry => entry.key === targetKey) ?? targets[0]
  const prompt = product && target && brief.trim() ? optimizationPrompt(product,target,brief) : ''
  async function review(text: string) {
    const result = await proposeOptimization(product,target,text)
    setProposal({ from:product,to:result.revised,scope:target.key,prompt,changes:differences(result.before,result.after),
      issues:result.issues.map(issue => issue.message) })
  }
  function run(task: () => Promise<unknown>) { setProposal(undefined); void action.run(task) }
  return <OpsMain title="AI 局部优化" subtitle="选定一个内容范围，检查差异后再写回产品。">
    <div className="ops-actions"><button className="btn" onClick={full}>返回 AI 配置助手</button></div>
    <Alert message={action.message} />
    <Panel title="选择修改范围">
      <div className="ops-fields"><ProductSelect products={projects} value={product?.id ?? ''} onChange={value => {
        setId(value); setTarget(''); setProposal(undefined); setBrief('')
      }} /><SelectField label="修改范围" value={target?.key ?? ''} choices={targets.map(entry => [entry.key,entry.label])} onChange={value => {
        setTarget(value); setProposal(undefined)
      }} /></div>
      <Field label="优化要求" multi value={brief} onChange={value => { setBrief(value); setProposal(undefined) }}
        placeholder="例如：保留评分，把第三题的场景和选项改得更具体。" />
      <div className="ops-actions"><button className="btn solid" disabled={action.busy || !prompt || !modelConfigured(api)} onClick={() => run(async () => {
        const text = await requestConfiguration(api,prompt,AbortSignal.timeout(180_000))
        setRaw(text); await review(text)
      })}>生成局部修改</button></div>
      <details><summary>外部 AI / 手动校验</summary><div className="ops-stack">
        <Field label="局部修改提示词" value={prompt} multi onChange={() => {}} />
        <button className="btn" disabled={!prompt} onClick={() => void action.run(() => copyText(prompt))}>复制局部提示词</button>
        <Field label="修改 JSON" multi value={raw} onChange={value => { setRaw(value); setProposal(undefined) }} />
        <button className="btn" disabled={action.busy || !target || !raw.trim()} onClick={() => run(() => review(raw))}>校验并比较</button>
      </div></details>
    </Panel>
    {proposal?.scope === target?.key && proposal?.prompt === prompt && <Panel title="确认修改"><Changes items={proposal.changes} />
      {!!proposal.issues.length && <details><summary>当前产品的 QA 提示</summary><ul>{proposal.issues.map((issue,i) => <li key={i}>{issue}</li>)}</ul></details>}
      <button className="btn solid" disabled={proposal.from !== product || !proposal.changes.length || action.busy}
        onClick={() => void action.run(() => accept(proposal.to,proposal.from))}>确认写入产品</button>
    </Panel>}
  </OpsMain>
}
