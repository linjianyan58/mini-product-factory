import { Check } from 'lucide-react'
import type { Info, ReportLabels, Theme } from '../core/schema'
import type { Project, ProjectEdit } from '../core/project'
import { themes } from '../data/themes'
import { ThemeThumbnail } from './theme-thumbnail'
import { Field, ImageField, NumberField, Panel, SelectField } from './fields'
import { CoverTools, type ImageModel } from './cover-tools'

export function BasicEditor({ product, edit, imageModel }: { product: Project; edit: ProjectEdit; imageModel: ImageModel }) {
  type StringInfoKey = Exclude<keyof Info, 'showDisclaimer'>
  const change = (key: StringInfoKey, value: string) => edit(current => ({ ...current, info: { ...current.info, [key]: value } }))
  const field = (key: StringInfoKey, label: string, multi = false, placeholder?: string) =>
    <Field id={`info-${key}`} label={label} value={product.info[key]} multi={multi} placeholder={placeholder} onChange={value => change(key, value)} />
  return <>
    <Panel title="产品资料" description="这些内容将出现在介绍页、营销文案、卖家 ZIP 和分享图中。">
      {field('name', '产品名称')}
      {field('subtitle', '产品副标题')}
      {field('description', '产品介绍', true)}
      <div className="form-grid">
        {field('price', '售价', false, '例如 9.9')}
        {field('originalPrice', '划线价', false, '例如 19.9')}
        {field('audience', '适用人数 / 场景', false, '例如 2–8 人聚会 / 单人测试')}
        {field('duration', '预计用时', false, '例如 3 分钟')}
      </div>
      <ImageField label="产品封面" value={product.info.cover} onChange={value => change('cover', value)} id="info-cover" />
      <CoverTools product={product} edit={edit} imageModel={imageModel} />
    </Panel>
    <Panel title="界面文案">
      {field('opening', '开场文案', true)}
      {field('instructions', product.engineId === 'quiz' ? '测试说明' : '使用说明', true)}
      {field('resultNote', '结果页说明', true)}
      {field('disclaimer', '补充说明 / 免责声明', true)}
      {field('faq', '售后 FAQ', true, '留空时营销页会自动生成默认售后 FAQ')}
      {field('brand', '分享图品牌标识', false, '例如 怪有用桌游社')}
      <label className="field-check">
        <input
          type="checkbox"
          checked={product.info.showDisclaimer !== false}
          onChange={event => edit(current => ({
            ...current,
            info: { ...current.info, showDisclaimer: event.target.checked },
          }))}
        />
        <span>启用娱乐免责声明（测试类建议开启）</span>
      </label>
      <label className="field-check">
        <input
          type="checkbox"
          checked={product.live?.enabled !== false}
          onChange={event => edit(current => ({
            ...current,
            live: { ...current.live, enabled: event.target.checked },
          }))}
        />
        <span>导出 HTML 启用实时统计、远程文案与底部公告（断网时自动降级纯离线）</span>
      </label>
    </Panel>
    {product.engineId === 'quiz' && <Panel title="报告字段名称" description="按测试类型修改报告标题。可选内容留空后不会出现在报告中。">
      <div className="form-grid">{([
        ['era','背景字段'], ['identity','身份字段'], ['occupation','职业字段'], ['traits','特点字段'],
        ['story','故事标题'], ['wish','心愿标题'], ['mapping','关联标题'],
      ] as [keyof ReportLabels, string][]).map(([key, label]) => <Field key={key} label={label}
        value={product.config.reportLabels[key]} onChange={value => edit(current => current.engineId === 'quiz' ? ({ ...current,
          config: { ...current.config, reportLabels: { ...current.config.reportLabels, [key]: value } },
        }) : current)} />)}</div>
    </Panel>}
  </>
}

const colorFields = [
  ['primary','主色'], ['secondary','辅助色'], ['background','背景色'], ['surface','卡片底色'],
  ['textColor','文字颜色'], ['buttonText','按钮文字'], ['border','边框颜色'],
] as const

export function ThemeEditor({ product, edit, presets = themes }: { product: Project; edit: ProjectEdit; presets?: Theme[] }) {
  const theme = product.theme
  return <>
    <Panel title="主题预设" description="选择预设后，可以继续调整颜色、字体与样式。">
      <div className="presets">{presets.map(preset => <button type="button" key={preset.id} className="preset"
        aria-pressed={preset.id === theme.id} onClick={() => edit(current => ({ ...current, theme: {
          ...structuredClone(preset),
          backgroundImage: preset.backgroundImage || current.theme.backgroundImage,
          mobileBackgroundImage: preset.mobileBackgroundImage || current.theme.mobileBackgroundImage,
        } }))}>
        <ThemeThumbnail product={product} theme={preset} />
        <span className="preset-label">{preset.name}{preset.id === theme.id && <Check size={16} />}</span>
      </button>)}</div>
    </Panel>
    <ThemeControls theme={theme} change={update => edit(current => ({ ...current, theme: update(current.theme) }))} />
  </>
}

type Tokens = Theme['tokens']
export function ThemeControls({ theme, change }: { theme: Theme; change: (update: (current: Theme) => Theme) => void }) {
  const set = <K extends keyof Theme>(key: K, value: Theme[K]) => change(current => ({ ...current, [key]: value }))
  const token = <K extends keyof Tokens>(key: K, value: Tokens[K]) => change(current => ({ ...current, tokens: { ...current.tokens, [key]: value } }))
  const numberTokens = [
    ['headingWeight','标题字重',400,900,100], ['bodyWeight','正文字重',300,700,100], ['lineHeight','行高',1.2,2.3,.05],
    ['pageWidth','页面宽度',420,1440,1], ['pageSpacing','页面间距',12,100,1], ['contentPadding','内容边距',8,84,1],
    ['cardGap','组件间距',4,42,1], ['imageRadius','图片圆角',0,48,1],
  ] as const
  return <>
    <Panel title="颜色与排版">
      <div className="form-grid colors">{colorFields.map(([key, label]) => <label key={key} className="field"><span>{label}</span>
        <span className="color-input"><input type="color" value={theme[key]} onChange={event => set(key, event.target.value)} /><code>{theme[key]}</code></span>
      </label>)}</div>
      <div className="form-grid">
        <NumberField label="字号（px）" value={theme.fontSize} min={12} max={24} step={1} onChange={value => set('fontSize', value)} />
        <NumberField label="圆角（px）" value={theme.radius} min={0} max={48} step={1} onChange={value => set('radius', value)} />
        <SelectField label="字体" value={theme.font} choices={ [['serif','系统衬线'],['sans','系统无衬线']] } onChange={value => set('font', value as Theme['font'])} />
        <SelectField label="卡片" value={theme.card} choices={ [['border','描边'],['soft','柔和阴影'],['flat','无边框']] } onChange={value => set('card', value as Theme['card'])} />
        <SelectField label="按钮" value={theme.button} choices={ [['solid','实色'],['outline','描边']] } onChange={value => set('button', value as Theme['button'])} />
        <SelectField label="结果卡片" value={theme.resultCard} choices={ [['frame','内框'],['plain','简洁']] } onChange={value => set('resultCard', value as Theme['resultCard'])} />
        <SelectField label="封面样式" value={theme.coverLayout} choices={ [['framed','相框'],['full','通栏']] } onChange={value => set('coverLayout', value as Theme['coverLayout'])} />
      </div>
      <div className="form-grid background-fields">
        <ImageField label="页面背景 · 横版" value={theme.backgroundImage} onChange={value => set('backgroundImage', value)} id="theme-background" />
        <ImageField label="页面背景 · 移动竖版" value={theme.mobileBackgroundImage} onChange={value => set('mobileBackgroundImage', value)} id="theme-mobile-background" />
      </div>
    </Panel>
    <Panel title="排版与组件">
      <div className="form-grid colors">{([
        ['muted','次级文字'],['accent','强调色'],['success','成功'],['warning','警告'],['error','错误'],
      ] as const).map(([key,label]) => <label className="field" key={key}><span>{label}</span>
        <span className="color-input"><input type="color" value={theme.tokens[key] ?? (key === 'muted' ? theme.secondary : theme.primary)}
          onChange={event => token(key, event.target.value)} /><code>{theme.tokens[key] ?? '跟随主题'}</code></span></label>)}
      </div>
      <div className="form-grid">
        <SelectField label="标题字体" value={theme.tokens.headingFont} choices={ [['inherit','跟随正文'],['serif','系统衬线'],['sans','系统无衬线'],['mono','系统等宽']] }
          onChange={value => token('headingFont', value as Tokens['headingFont'])} />
        {numberTokens.map(([key,label,min,max,step]) => <NumberField key={key} label={label} min={min} max={max} step={step}
          value={theme.tokens[key]} onChange={value => { if (!key.endsWith('Weight') || Number.isInteger(value)) token(key, value) }} />)}
        <SelectField label="输入框" value={theme.tokens.inputStyle} choices={ [['filled','填色'],['outline','描边']] } onChange={value => token('inputStyle', value as Tokens['inputStyle'])} />
        <SelectField label="排版样式" value={theme.tokens.presentation} choices={ [['standard','通用'],['editorial','编辑排版'],['illustrated','插画排版'],['instrument','工具排版']] }
          onChange={value => token('presentation', value as Tokens['presentation'])} />
        <SelectField label="选择样式" value={theme.tokens.tabStyle} choices={ [['outline','描边'],['filled','强调底色']] } onChange={value => token('tabStyle', value as Tokens['tabStyle'])} />
        <SelectField label="进度条" value={theme.tokens.progressStyle} choices={ [['rounded','圆角'],['square','直角']] } onChange={value => token('progressStyle', value as Tokens['progressStyle'])} />
        <SelectField label="弹窗样式" value={theme.tokens.modalStyle} choices={ [['border','描边'],['soft','柔和阴影']] } onChange={value => token('modalStyle', value as Tokens['modalStyle'])} />
      </div>
    </Panel>
    <Panel title="纹理与动效" description="主题纹理只在未上传自定义背景时生效；系统减少动态效果设置优先。">
      <div className="form-grid">
        <SelectField label="背景纹理" value={theme.tokens.texture} choices={ [['none','纯色'],['paper','纸面'],['tiles','方格'],['aura','弥散光晕'],['dots','手账点阵'],['grid','精密网格']] } onChange={value => token('texture', value as Tokens['texture'])} />
        <SelectField label="阴影" value={theme.tokens.shadow} choices={ [['auto','跟随卡片'],['soft','柔和'],['offset','波普立体'],['none','关闭']] } onChange={value => token('shadow', value as Tokens['shadow'])} />
        <SelectField label="页面动效" value={theme.tokens.motion} choices={ [['none','关闭'],['gentle','轻量'],['immersive','沉浸']] } onChange={value => token('motion', value as Tokens['motion'])} />
      </div>
    </Panel>
  </>
}
