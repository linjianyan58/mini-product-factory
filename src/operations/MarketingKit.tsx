import { useEffect, useRef, useState } from 'react'
import { Download, ImagePlus } from 'lucide-react'
import { Field, Panel } from '../components/fields'
import { GenerationProgress } from '../components/generation-progress'
import type { Project } from '../core/project'
import { modelConfigured, type ApiSettings } from '../services/completion'
import { requestValidatedConfiguration } from '../services/structured-generation'
import { isArtwork, kitOrder, kitSlots, type KitSlot } from './marketing-format'
import { downloadMarketingBundle } from './marketing-bundle'
import { addKitAsset, buildLocalKitState, generateKitAsset, imagePrompt, pendingKitSlots, type ScreenCache } from './marketing-kit'
import { marketingKitPrompt, parseMarketingKit } from './marketing'
import type { Marketing } from './model'
import { Alert, copyText, messageOf, useAction } from './ui'

type Props = {
  project: Project; pack: Marketing; api: ApiSettings; imageApi: ApiSettings
  editing: boolean; setGenerating: (value: boolean) => void; save: (pack: Marketing) => Promise<void>; settings: () => void
  onPriceChange?: (price: string) => void
}
export function MarketingKit({ project,pack,api,imageApi,editing,setGenerating,save,settings,onPriceChange }: Props) {
  const [direction,setDirection] = useState('')
  const [raw,setRaw] = useState('')
  const [active,setActive] = useState<'text'|'repair'|KitSlot>()
  const [running,setRunning] = useState(false)
  const [errors,setErrors] = useState<Partial<Record<KitSlot,string>>>({})
  const controller = useRef<AbortController>()
  const action = useAction()
  useEffect(() => () => controller.current?.abort(),[])
  const kit = pack.aiKit
  const stale = kit && kit.projectUpdatedAt !== project.updatedAt
  const textReady = modelConfigured(api)
  const pending = pendingKitSlots(pack)
  const completed = kit ? kitOrder.length - pending.length : 0
  const prompt = marketingKitPrompt(project, pack, direction)
  const resumable = pending.length > 0

  async function batch(task: (signal: AbortSignal) => Promise<void>) {
    if (controller.current) return
    const request = new AbortController()
    controller.current = request
    setRunning(true);setGenerating(true)
    try {
      await task(request.signal)
    } catch (cause) {
      if (request.signal.aborted) action.setMessage('已停止。可继续补齐尚未保存的图片。')
      else action.setMessage(messageOf(cause))
    } finally {
      controller.current = undefined
      setRunning(false);setActive(undefined);setGenerating(false)
    }
  }
  async function images(
    start: Marketing,
    signal: AbortSignal,
    previousCompleted: Partial<Record<KitSlot, string>> = {},
  ) {
    let current = start
    let problem = ''
    const cache: ScreenCache = new Map()
    for (const slot of pendingKitSlots(start)) {
      signal.throwIfAborted()
      setErrors(previous => ({ ...previous, [slot]: undefined }))
      setActive(slot)
      let data: string
      try {
        data = await generateKitAsset(project, current.aiKit!, slot, imageApi, signal, cache)
      } catch (cause) {
        signal.throwIfAborted()
        const message = messageOf(cause)
        setErrors(previous => ({ ...previous, [slot]: message }))
        if (!problem) problem = message
        continue
      }
      signal.throwIfAborted()
      current = addKitAsset(current, current.aiKit!, slot, data, previousCompleted[slot])
      await save(current)
    }
    signal.throwIfAborted()
    const remaining = pendingKitSlots(current).length
    const completedCount = kitOrder.length - remaining
    if (completedCount === 0 && problem) {
      throw new Error('未能更新任何宣传图片：' + problem)
    }
    const status = '已保存商品资料、文案和 ' + completedCount + '/' + kitOrder.length + ' 张真实界面素材。'
    action.setMessage(status + (remaining ? ' 可点击「继续补齐素材」重试未成功项目。' : '') + (problem ? '\n' + problem : ''))
  }

  function generate() {
    void action.run(() => batch(async signal => {
      setErrors({})
      setActive('text')
      const prevCompleted = pack.aiKit?.completed ?? {}
      const draft = await requestValidatedConfiguration({
        api,
        prompt,
        signal,
        repair: '上次生成的营销套装 JSON 格式或字段不符合 Schema，请严格输出单个合法 JSON 对象（英文双引号，含 packaging、5 条 variants、visuals）并确保不含虚假销量/好评承诺。',
        onRepair: () => setActive('repair'),
        parse: rawOutput => parseMarketingKit(rawOutput, project, pack),
      })
      signal.throwIfAborted()
      await save(draft)
      await images(draft, signal, prevCompleted)
    }))
  }

  function generateRealAssetsOnly() {
    void action.run(() => batch(async signal => {
      setErrors({})
      const prevCompleted = pack.aiKit?.completed ?? {}
      const nextKit = kit && !stale ? kit : buildLocalKitState(project, pack)
      const seeded: Marketing = { ...pack, aiKit: { ...nextKit, completed: {} } }
      await images(seeded, signal, prevCompleted)
    }))
  }
  return <Panel title="AI 一键生成营销套装" description="生成商品资料、5 版小红书文案，并自动捕捉真实产品界面排版制作 7 张宣传素材（无需图片模型）。">
    <div className="ops-kit-setup">
      <div className="ops-fields">
        <Field label="推广方向（选填）" value={direction} onChange={setDirection} placeholder="例如，突出通勤时几分钟就能体验完的特点" />
        {onPriceChange && (
          <div className="ops-stack">
            <Field label="商品售价（元，选填）" value={pack.price ?? ''} onChange={onPriceChange} placeholder="例如 0.99；留空则禁止 AI 编造价格" />
            {!(pack.price ?? '').trim() && <p className="ops-muted">未填写售价，AI 生成的文案将不含价格。</p>}
          </div>
        )}
      </div>
      <div className="ops-kit-models">
        <span>文字模型 · {textReady ? api.model : '待配置'}</span>
        <span>视觉素材 · 真实界面自动捕捉与排版</span>
        <button type="button" className="btn compact" disabled={running} onClick={settings}>配置 AI 模型</button>
      </div>
    </div>
    <div className="ops-actions">
      <button type="button" className="btn solid" disabled={!textReady || running || editing || action.busy} onClick={generate}>
        <ImagePlus size={17} />{kit ? '重新生成整套' : '一键生成文字和图片'}
      </button>
      <button type="button" className="btn" disabled={running || editing || action.busy} onClick={generateRealAssetsOnly}>
        {kit ? '仅重新生成 7 张真实界面素材' : '直接生成 7 张真实界面素材'}
      </button>
      {kit && pending.length > 0 && <button type="button" className="btn" disabled={!resumable || !!stale || running || editing || action.busy}
        onClick={() => void action.run(() => batch(signal => images(pack, signal)))}>继续补齐图片</button>}
      {(pack.copy.length > 0 || pack.assets.length > 0 || Boolean(pack.cover || pack.preview)) && <button
        type="button"
        className="btn"
        disabled={running || editing}
        onClick={() => {
          const result = downloadMarketingBundle(project, pack)
          action.setMessage(`已导出营销素材包（共 ${result.count} 个文件，含 ${result.imageCount} 张图片）。`)
        }}
      ><Download size={16} />一键下载全部素材（ZIP）</button>}
      {running && <button type="button" className="btn" onClick={() => controller.current?.abort()}>停止生成</button>}
    </div>
    <p className="ops-muted">文字模型仅调用 1 次；7 张宣传素材均基于当前产品的真实界面截图与手机样机自动排版生成，无需图片模型。</p>
    {!textReady && <p className="ops-muted">未配置文字模型时，也可以直接点击「直接生成 7 张真实界面素材」，或在下方导入外部 AI 的套装 JSON。</p>}
    {stale && (
      <div className="ops-stale-banner" role="note">
        <div>
          <strong>内容已变化，宣传图建议重新生成</strong>
          <p>检测到产品内容或结果描述在生成套装后有修改，旧宣传图不会自动同步更新，建议刷新 7 张界面素材后再导出。</p>
        </div>
        <button type="button" className="btn compact solid" disabled={running || editing || action.busy} onClick={generateRealAssetsOnly}>一键更新 7 张宣传图</button>
      </div>
    )}
    {running && (
      <GenerationProgress
        active={running}
        stage={
          active === 'text' ? '正在撰写商品资料和小红书文案…' :
          active === 'repair' ? '检测到格式偏差，正在自动修复并重试（1/1）…' :
          active ? `正在制作${kitSlots[active]}…` : '正在准备素材…'
        }
        estimate={active === 'text' || active === 'repair' ? '文字方案约需 15–40 秒' : `实时界面排版约需 10–25 秒（${completed}/${kitOrder.length}）`}
        current={active === 'text' || active === 'repair' ? undefined : completed}
        total={active === 'text' || active === 'repair' ? undefined : kitOrder.length}
      />
    )}
    {kit && <div className="ops-kit-progress">
      <label>宣传素材已保存 {completed}/{kitOrder.length}<progress max={kitOrder.length} value={completed} /></label>
      <ul aria-label="宣传素材生成进度">
        {kitOrder.map(slot => <li key={slot}>
          <span>{kitSlots[slot]}</span>
          <small>{active === slot ? '制作中' : !pending.includes(slot) ? '已保存' : errors[slot] ? '需重试' : '待制作'}</small>
          {errors[slot] && <p className="error-text">{errors[slot]}</p>}
        </li>)}
      </ul>
    </div>}
    <Alert message={action.message} />
    <details><summary>外部 AI 与图片提示词</summary><div className="ops-stack">
      <button className="btn" disabled={running} onClick={() => void action.run(() => copyText(prompt))}>复制整套营销提示词</button>
      <Field label="套装 JSON" value={raw} onChange={setRaw} multi />
      <button className="btn" disabled={running || editing || action.busy || !raw.trim()}
        onClick={() => void action.run(async () => {
          setGenerating(true)
          try {
            await save(parseMarketingKit(raw,project,pack))
            setErrors({});setRaw('')
            action.setMessage('套装文字和图片提示词已保存。可继续补齐宣传图片。')
          } finally { setGenerating(false) }
        })}>校验并填入套装文字</button>
      {kit && kitOrder.filter(isArtwork).map(slot => <details key={slot}>
        <summary>{kitSlots[slot]}提示词</summary>
        <p className="ops-prompt-text">{imagePrompt(kit,slot)}</p>
        <button className="btn compact" disabled={running} onClick={() => void action.run(() => copyText(imagePrompt(kit,slot)))}>复制提示词</button>
      </details>)}
    </div></details>
  </Panel>
}
