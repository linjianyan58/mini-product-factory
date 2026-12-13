# Visual Theme System Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将现有 10 套“换色主题”升级为可继承、可离线导出的独立视觉母版，并用真实产品缩略图替换主题选择器中的色块。

**Architecture:** 保留三种引擎的 DOM、状态和导出逻辑，通过 `Theme.styleId` 与 `body[data-visual-style]` 关联视觉母版；全部风格由按主题拆分的 CSS 实现。工作台使用同一 `buildProductHtml()` 的沙箱 iframe 生成缩略预览，保证选择器、实时预览和导出使用同一播放器。

**Tech Stack:** React 18、TypeScript、Zod、Vite 6、原生 CSS/容器查询、Vitest、Playwright Core；不增加生产依赖。

---

## 执行前约束

- 先读设计文档：`docs/superpowers/specs/2026-11-21-visual-theme-system-design.md`。
- 已确认的视觉小稿保存在 `.superpowers/brainstorm/theme-workshop-20261121/content/style-system.html`，仅作设计参考，不得被生产代码依赖。
- 不手改 `src/core/runtime/*.generated.js`，运行 `npm run runtime` 生成。
- 不引入在线字体、图片、图标、动画库或 CSS 框架。
- 当前目录不是 Git 仓库，本清单不包含提交操作。不要自行初始化、提交或推送。
- PowerShell 下统一使用 `npm.cmd`，避免出现执行策略问题。
- 每完成一个任务都运行指定验证；不得把“页面能打开”当作视觉验收完成。

### Task 1: 建立稳定的视觉母版标识与兼容回退

**Files:**
- Create: `src/core/visual-styles.ts`
- Create: `src/core/visual-styles.test.ts`
- Modify: `src/core/schema.ts:1-47`
- Modify: `src/data/themes/presets.json`
- Test: `src/core/visual-styles.test.ts`, `src/core/theme.test.ts`

- [x] **Step 1: 确认环境并写出失败测试**

运行：

```sh
node -v
npm.cmd run runtime
npx.cmd vitest run src/core/visual-styles.test.ts src/core/theme.test.ts
```

环境要求：Node 输出必须为 `v22.12.0` 或更高；低于要求时先由用户升级环境。两个测试文件尚不存在时，新增 `src/core/visual-styles.test.ts`：

```ts
import { describe, expect, it } from 'vitest'
import { visualStyleFor, visualStyleIds } from './visual-styles'
import { defaultTheme, themes } from '../data/themes'
import { themeSchema } from './schema'

describe('视觉母版标识', () => {
  it('十套内置主题各自绑定同名母版且没有遗漏', () => {
    expect(themes).toHaveLength(10)
    expect(new Set(themes.map(theme => theme.styleId))).toEqual(new Set(visualStyleIds))
    for (const theme of themes) expect(visualStyleFor(theme)).toBe(theme.id)
  })

  it('旧内置主题按 id 回退，复制主题保留母版', () => {
    expect(visualStyleFor({ id: 'archive' })).toBe('archive')
    expect(visualStyleFor({ id: 'copy-1', styleId: 'archive' })).toBe('archive')
    expect(visualStyleFor({ ...defaultTheme, id: 'custom-copy', styleId: 'modern' })).toBe('modern')
  })

  it('旧自定义主题和导入主题不错误套用内置母版', () => {
    expect(visualStyleFor({ id: crypto.randomUUID() })).toBe('custom')
    const imported = themeSchema.parse({ ...defaultTheme, id: 'external', styleId: undefined })
    expect(visualStyleFor(imported)).toBe('custom')
  })
})
```

再次运行上述 Vitest 命令。预期：FAIL，提示找不到 `./visual-styles`，或主题缺少 `styleId`。

- [x] **Step 2: 实现母版列表和回退函数**

创建 `src/core/visual-styles.ts`：

```ts
export const visualStyleIds = [
  'archive', 'editorial', 'illustrated', 'modern', 'kinfolk',
  'pixel', 'tarot', 'dopamine', 'botanical', 'cyber',
] as const

export type VisualStyleId = typeof visualStyleIds[number]

export function visualStyleFor(theme: { id: string; styleId?: VisualStyleId }): VisualStyleId | 'custom' {
  const candidate = theme.styleId ?? theme.id
  return (visualStyleIds as readonly string[]).includes(candidate) ? candidate as VisualStyleId : 'custom'
}
```

- [x] **Step 3: 将可选 styleId 加入 Schema**

在 `src/core/schema.ts` 顶部加入：

```ts
import { visualStyleIds } from './visual-styles'
```

在 `themeSchema` 的 `id, name` 后增加：

```ts
  styleId: z.enum(visualStyleIds).optional(),
```

不要给 `styleId` 设置全局默认值；旧自定义 ID 必须由 `visualStyleFor()` 回退到 `custom`。

- [x] **Step 4: 为 10 个预设补齐 styleId**

在 `src/data/themes/presets.json` 的每个对象中，紧跟 `id` 添加同名 `styleId`：

```json
{ "id": "archive", "styleId": "archive" }
{ "id": "editorial", "styleId": "editorial" }
{ "id": "illustrated", "styleId": "illustrated" }
{ "id": "modern", "styleId": "modern" }
{ "id": "kinfolk", "styleId": "kinfolk" }
{ "id": "pixel", "styleId": "pixel" }
{ "id": "tarot", "styleId": "tarot" }
{ "id": "dopamine", "styleId": "dopamine" }
{ "id": "botanical", "styleId": "botanical" }
{ "id": "cyber", "styleId": "cyber" }
```

以上每一行只说明该对象应新增的字段，实际编辑必须保留对象中已有的 `name`、颜色、`tokens` 等全部字段，不得用这些单行替换整个对象。

- [x] **Step 5: 验证母版继承并确认既有主题测试通过**

运行：

```sh
npx.cmd vitest run src/core/visual-styles.test.ts src/core/theme.test.ts
```

预期：两个文件全部 PASS。再确认复制逻辑 `structuredClone(source)` 和 `{ ...preset }` 会自然携带 `styleId`，不要添加按新随机 ID 清除 `styleId` 的代码。

### Task 2: 将母版样式注入所有预览和离线导出

**Files:**
- Create: `src/core/runtime/themes/index.ts`
- Create: `src/core/runtime/themes/base.css`
- Create: `src/core/runtime-themes.test.ts`
- Modify: `src/core/runtime/shell.ts:1-40`
- Modify: `src/core/export.ts:1-14`

- [x] **Step 1: 写失败的样式装配测试**

创建 `src/core/runtime-themes.test.ts`：

```ts
import { describe, expect, it } from 'vitest'
import { buildProductHtml } from './export'
import { createAnyProject } from './project'
import { engineIds } from './engines/registry'
import { themes } from '../data/themes'

describe('视觉母版装配', () => {
  it('三种引擎都包含母版运行时', () => {
    for (const engineId of engineIds) {
      const project = createAnyProject(engineId, themes[0])
      const html = buildProductHtml(project)
      expect(html).toContain('dataset.visualStyle')
      expect(html).not.toMatch(/(?:@import|<link)[^\n]+https?:/)
    }
  })
})
```

Vitest 会将项目当前的 CSS `?raw` 导入替换为空字符串，因此该测试只检查生成运行时，CSS 源文件由 `scripts/assert-theme-style.mjs` 结构测试验证。运行 `npx.cmd vitest run src/core/runtime-themes.test.ts`，预期 FAIL：导出中没有 `dataset.visualStyle`。

- [x] **Step 2: 设置 data-visual-style**

在 `src/core/runtime/shell.ts` 顶部加入：

```ts
import { visualStyleFor } from '../visual-styles'
```

在 `themeRuntime()` 设置其他 `dataset` 的代码后加入：

```ts
  document.body.dataset.visualStyle = visualStyleFor(theme)
```

不要根据自定义主题的新 UUID 生成 CSS 选择器，统一通过 `visualStyleFor()` 解析。

- [x] **Step 3: 添加通用母版 CSS**

创建 `src/core/runtime/themes/base.css`：

```css
body[data-visual-style] { --visual-signature: "custom"; }
body[data-visual-style] .screen { isolation: isolate; }
body[data-visual-style] .screen::before,
body[data-visual-style] .screen::after { pointer-events: none; }
@media(prefers-reduced-motion:reduce) {
  *, *::before, *::after {
    animation-duration: 0s !important;
    animation-iteration-count: 1 !important;
    scroll-behavior: auto !important;
    transition-duration: 0s !important;
  }
}
```

创建 `src/core/runtime/themes/index.ts`，先只聚合基础样式：

```ts
import base from './base.css?raw'
export const visualStyles = base
```

- [x] **Step 4: 在导出顺序最后接入母版样式**

将 `src/core/export.ts` 顶部改为同时导入：

```ts
import css from './runtime/player.css?raw'
import { visualStyles } from './runtime/themes'
```

将装配行改为：

```ts
<title>数字产品</title><link rel="icon" href="data:,"><style>${css}\n${styles}\n${visualStyles}</style></head>
```

母版 CSS 必须最后出现，才能覆盖通用和引擎默认样式。

- [x] **Step 5: 生成运行时并验证**

运行：

```sh
npm.cmd run runtime
npx.cmd vitest run src/core/runtime-themes.test.ts src/core/factory.test.ts
```

预期：全部 PASS；`player.generated.js`、`story.entry.generated.js`、`utility.entry.generated.js` 会更新，这是构建产物。

### Task 3: 建立主题样式文件的自动结构测试

**Files:**
- Modify: `src/core/runtime-themes.test.ts`
- Create: `scripts/theme-style-assertions.mjs`
- Create: `scripts/assert-theme-style.mjs`

- [x] **Step 1: 添加每套母版的含义检查接口**

Vitest 会将 `?raw` CSS 导入替换为空字符串，且项目没有 Node 类型依赖，因此 CSS 源码结构断言使用独立 Node 脚本。创建 `scripts/theme-style-assertions.mjs`，导出 `assertThemeStyle(id, source)`：

- `base` 必须含 `--visual-signature`、`prefers-reduced-motion: reduce`，且不得有外链 URL 或 `@import`。
- 每个主题必须含 `body[data-visual-style=<id>]`、对应 `--visual-signature`、`.screen`、`button`、`.option`；不得有外链 URL 或 `@import`。

创建 `scripts/assert-theme-style.mjs`，读取 `src/core/runtime/themes/<id>.css` 后调用该 helper；允许 `base` 和十个确认过的主题 ID。后续每套主题任务使用 `node scripts/assert-theme-style.mjs <id>` 验证结构。

在此步只验证基础测试：

```sh
npx.cmd vitest run src/core/runtime-themes.test.ts
node scripts/assert-theme-style.mjs base
```

预期：既有测试继续 PASS。

### Task 4: 用真实 iframe 缩略图替换两个主题选择器的色块

**Files:**
- Create: `src/components/theme-thumbnail.tsx`
- Create: `src/components/theme-thumbnail.test.tsx`
- Modify: `src/components/product-fields.tsx:45-58`
- Modify: `src/pages/ThemeCenter.tsx:59-92`
- Modify: `src/workspace.css:131-136,213-223`
- Test: `scripts/theme-visual-browser.mjs`（Task 15 创建并完成浏览器断言）

- [x] **Step 1: 先写缩略 iframe 的失败测试**

在 `src/components/theme-thumbnail.test.tsx` 验证组件输出 `srcDoc` 离线播放器 iframe、空标题、隐藏于辅助树、不可 Tab 聚焦、lazy 加载和 sandbox 限制。先运行：

```sh
npx.cmd vitest run src/components/theme-thumbnail.test.tsx
```

预期因组件模块尚不存在而失败。

- [x] **Step 2: 创建共享真实缩略图组件**

创建 `src/components/theme-thumbnail.tsx`：

```tsx
import { useMemo } from 'react'
import { buildProductHtml } from '../core/export'
import type { Project } from '../core/project'
import type { Theme } from '../core/schema'

export function ThemeThumbnail({ product, theme }: { product: Project; theme: Theme }) {
  const source = useMemo(() => buildProductHtml({ ...product, theme: structuredClone(theme) }), [product, theme])
  return <span className="theme-thumbnail" aria-hidden="true">
    <iframe srcDoc={source} title="" tabIndex={-1} loading="lazy" sandbox="allow-scripts allow-forms" />
  </span>
}
```

这里的 `400% + scale(.25)` 由下一步 CSS 完成；不要添加第二个实时交互 Preview，也不要在卡片中注册题目操作。

- [x] **Step 3: 替换产品编辑页色块**

在 `src/components/product-fields.tsx` 导入：

```ts
import { ThemeThumbnail } from './theme-thumbnail'
```

将 `ThemeEditor` 中 `.preset-colors` 整块替换为：

```tsx
<ThemeThumbnail product={product} theme={preset} />
```

保留原按钮的 `aria-pressed`、主题名称、勾选图标及应用主题逻辑。

- [x] **Step 4: 替换视觉主题页色块**

在 `src/pages/ThemeCenter.tsx` 导入：

```ts
import { ThemeThumbnail } from '../components/theme-thumbnail'
```

将 `library-swatches` 色块替换为：

```tsx
{base && <ThemeThumbnail product={base} theme={theme} />}
```

当用户切换预览引擎时，`base` 改变，全部缩略图使用该引擎重新生成。保留 `strong` 主题名和默认状态作为可访问名称。

- [x] **Step 5: 添加固定渲染比例与选择卡布局**

在 `src/workspace.css` 添加，删除不再使用的 `.library-swatches` 与 `.preset-colors`：

```css
.theme-thumbnail { display: block; grid-column: 1/-1; inline-size: 100%; aspect-ratio: 1.55; border-radius: 4px; overflow: hidden; background: #eee; pointer-events: none; }
.theme-thumbnail iframe { display: block; inline-size: 400%; block-size: 400%; border: 0; pointer-events: none; transform: scale(.25); transform-origin: top left; }
.library-list { grid-template-columns: repeat(2,minmax(0,1fr)); gap: 9px; }
.library-option { padding: 6px; }
.library-option strong, .library-option small { margin-inline: 3px; }
.preset .theme-thumbnail { aspect-ratio: 1.8; }
@media(max-width:1180px) {
  .theme-library { grid-template-columns: minmax(240px,.85fr) minmax(340px,1.4fr); }
  .library-preview { grid-column: 1/-1; }
}
@media(max-width:650px) {
  .theme-library { grid-template-columns: 1fr; }
  .library-list { grid-template-columns: repeat(2,minmax(0,1fr)); }
}
```

- [x] **Step 6: 编译并进行首轮工作台检查**

运行：

```sh
npx.cmd vitest run src/components/theme-thumbnail.test.tsx src/core/runtime-themes.test.ts
npm.cmd run build
```

预期：全部通过。启动 `npm.cmd run dev` 后，视觉主题页应出现 10 个沙箱 iframe 缩略图，产品编辑的“视觉主题”页不再出现 `.preset-colors`；点击缩略卡仍只切换主题，不触发 iframe 内部交互。

### Task 5: 母版 01 — 东方复古神秘风 archive

**Files:**
- Create: `src/core/runtime/themes/archive.css`
- Modify: `src/core/runtime/themes/index.ts`
- Test: `node scripts/assert-theme-style.mjs archive`

- [x] **Step 1: 运行缺失母版的失败断言**

运行 `node scripts/assert-theme-style.mjs archive`，预期因 `archive.css` 尚不存在而失败。

- [x] **Step 2: 实现 archive 完整基础母版**

创建 `archive.css`：

```css
body[data-visual-style=archive] { --visual-signature:"archive"; --heading-weight:600; background-image:var(--background-image,radial-gradient(circle at 82% 12%,#a83e2b24,transparent 42%),radial-gradient(circle at 12% 86%,#dfb58315,transparent 45%)); }
body[data-visual-style=archive] .screen { max-inline-size:58rem; border-color:color-mix(in srgb,var(--border) 82%,transparent); box-shadow:0 20px 70px #0003; }
body[data-visual-style=archive] .screen::before { content:""; position:absolute; inset:8px; border:1px solid color-mix(in srgb,var(--secondary) 28%,transparent); border-radius:calc(var(--radius) - 2px); }
body[data-visual-style=archive] .screen > * { position:relative; z-index:1; }
body[data-visual-style=archive] h1 { font-family:var(--heading-font); font-weight:600; letter-spacing:.09em; }
body[data-visual-style=archive] .subtitle { color:var(--secondary); letter-spacing:.04em; }
body[data-visual-style=archive] button { border-radius:2px; letter-spacing:.04em; }
body[data-visual-style=archive] .primary { border:1px solid var(--secondary); }
body[data-visual-style=archive] .option { border-radius:2px; background:color-mix(in srgb,var(--surface) 90%,var(--primary)); }
body[data-visual-style=archive] .option[data-index]::after { border:1px solid var(--border); border-radius:0; background:transparent; }
body[data-visual-style=archive] .quiz-front { gap:clamp(24px,5cqi,48px); }
body[data-visual-style=archive] .cover-frame { outline:1px solid var(--border); outline-offset:5px; }
body[data-visual-style=archive] .quiz-front-copy > .meta,body[data-visual-style=archive] .story-stat { border-radius:0; letter-spacing:.04em; }
body[data-visual-style=archive] progress { block-size:4px; }
body[data-visual-style=archive] .report-match { border-radius:0; border-block:1px solid var(--primary); border-inline:0; background:transparent; }
body[data-visual-style=archive] .story-hud { border-block:1px solid var(--border); padding-block:12px; }
body[data-visual-style=archive] .story-choices button { border-inline-start:3px solid var(--primary); }
body[data-visual-style=archive] .utility-total { font-weight:500; letter-spacing:.03em; }
body[data-visual-style=archive] .utility-field input,body[data-visual-style=archive] .utility-stat { border-radius:0; }
@container(min-width:680px) { body[data-visual-style=archive] .screen-intro .quiz-front { grid-template-columns:minmax(0,1.15fr) minmax(0,1fr); } }
```

在 `themes/index.ts` 增加并按列表顺序聚合：

```ts
import archive from './archive.css?raw'
export const visualStyles = [base, archive].join('\n')
```

每套后续任务都保留已有导入，将新文件追加到数组，不得覆盖前面的主题。

- [x] **Step 3: 验证**

运行 `node scripts/assert-theme-style.mjs archive` 和 `npx.cmd vitest run src/core/runtime-themes.test.ts`，预期 PASS。人工检查设计中要求的卷宗双栏、细铜框、印章感元信息；不得在缩略浏览器检查前宣告视觉完成。

### Task 6: 母版 02 — 杂志编辑设计风 editorial

**Files:**
- Create: `src/core/runtime/themes/editorial.css`
- Modify: `src/core/runtime/themes/index.ts`
- Test: `node scripts/assert-theme-style.mjs editorial`

- [x] **Step 1: 运行缺失母版的失败断言**

运行 `node scripts/assert-theme-style.mjs editorial`，预期因 `editorial.css` 尚不存在而失败。

- [x] **Step 2: 实现 editorial 完整基础母版**

创建 `editorial.css`：

```css
body[data-visual-style=editorial] { --visual-signature:"editorial"; --heading-weight:600; }
body[data-visual-style=editorial] .screen { max-inline-size:62rem; border:0; border-block:1px solid var(--border); background:transparent; }
body[data-visual-style=editorial] .screen-intro { border-top:4px solid var(--primary); }
body[data-visual-style=editorial] h1 { font-size:clamp(2.2rem,1.4rem + 4vw,4.6rem); letter-spacing:-.035em; line-height:1.02; }
body[data-visual-style=editorial] h2 { font-family:var(--heading-font); }
body[data-visual-style=editorial] .quiz-front-copy > .meta { border:0; border-block:1px solid var(--border); border-radius:0; background:transparent; padding-inline:0; }
body[data-visual-style=editorial] button { border-radius:0; }
body[data-visual-style=editorial] .primary { border:0; border-bottom:2px solid var(--primary); background:transparent; color:var(--primary); padding-inline:2px; }
body[data-visual-style=editorial] .secondary { border-color:var(--border); }
body[data-visual-style=editorial] .option { border:0; border-top:1px solid var(--border); border-radius:0; background:transparent; padding-inline:4px; }
body[data-visual-style=editorial] .options .option:last-child { border-bottom:1px solid var(--border); }
body[data-visual-style=editorial] .option:checked,body[data-visual-style=editorial] .option:has(input:checked) { background:color-mix(in srgb,var(--primary) 7%,transparent); }
body[data-visual-style=editorial] .option[data-index]::after { border-radius:0; background:transparent; color:var(--primary); }
body[data-visual-style=editorial] .cover-frame,body[data-visual-style=editorial] .cover { border:0; padding:0; background:transparent; border-radius:0; }
body[data-visual-style=editorial] progress { block-size:3px; }
body[data-visual-style=editorial] .dimension-spectrum { border:0; border-block:1px solid var(--border); border-radius:0; background:transparent; }
body[data-visual-style=editorial] .story-hud { border-top:3px solid var(--primary); }
body[data-visual-style=editorial] .story-stat,body[data-visual-style=editorial] .story-ending-tag { border:0; border-radius:0; background:transparent; padding-inline:0; }
body[data-visual-style=editorial] .story-choices button { border:0; border-top:1px solid var(--border); background:transparent; }
body[data-visual-style=editorial] .utility-form { border-top:3px solid var(--primary); padding-top:20px; }
body[data-visual-style=editorial] .utility-field input,body[data-visual-style=editorial] .utility-stat { border:0; border-bottom:1px solid var(--border); border-radius:0; background:transparent; }
```

- [x] **Step 3: 验证**

导入并追加 `editorial` 后运行 `node scripts/assert-theme-style.mjs editorial` 和 `npx.cmd vitest run src/core/runtime-themes.test.ts`，预期 PASS。设计检查：头版大标题、期号感元信息、线框分隔，不得退回普通圆角卡片。

### Task 7: 母版 03 — 可爱插画风 illustrated

**Files:**
- Create: `src/core/runtime/themes/illustrated.css`
- Modify: `src/core/runtime/themes/index.ts`
- Test: `node scripts/assert-theme-style.mjs illustrated`

- [x] **Step 1: 运行缺失母版的失败断言**

运行 `node scripts/assert-theme-style.mjs illustrated`，预期因 `illustrated.css` 尚不存在而失败。

- [x] **Step 2: 实现 illustrated 完整基础母版**

创建 `illustrated.css`：

```css
body[data-visual-style=illustrated] { --visual-signature:"illustrated"; --heading-weight:800; }
body[data-visual-style=illustrated] .screen { max-inline-size:54rem; border:2px solid var(--text); border-radius:28px 20px 30px 22px; box-shadow:5px 5px 0 color-mix(in srgb,var(--secondary) 48%,transparent); }
body[data-visual-style=illustrated] .screen::after { content:"✿"; position:absolute; right:20px; top:14px; color:var(--primary); font-size:1.7rem; transform:rotate(12deg); }
body[data-visual-style=illustrated] h1 { letter-spacing:-.035em; }
body[data-visual-style=illustrated] .quiz-front-copy > .meta { border:1.5px solid var(--text); background:color-mix(in srgb,var(--secondary) 16%,var(--surface)); font-weight:700; transform:rotate(-1deg); }
body[data-visual-style=illustrated] button { border:1.5px solid var(--text); border-radius:999px; box-shadow:2px 2px 0 var(--text); }
body[data-visual-style=illustrated] button:active:not(:disabled) { transform:translate(1px,1px); box-shadow:1px 1px 0 var(--text); }
body[data-visual-style=illustrated] .primary { border-color:var(--text); }
body[data-visual-style=illustrated] .option { border:1.5px solid var(--text); border-radius:18px 14px 20px 15px; background:var(--surface); }
body[data-visual-style=illustrated] .option:has(input:checked) { border-color:var(--text); background:color-mix(in srgb,var(--primary) 15%,var(--surface)); box-shadow:3px 3px 0 var(--text); }
body[data-visual-style=illustrated] .option[data-index]::after { border:1px solid var(--text); border-radius:50%; }
body[data-visual-style=illustrated] .cover-frame { border:1.5px solid var(--text); border-radius:25px 16px 27px 18px; transform:rotate(-1deg); }
body[data-visual-style=illustrated] progress { block-size:10px; border:1px solid var(--text); background:var(--surface); }
body[data-visual-style=illustrated] .dimension-spectrum,body[data-visual-style=illustrated] .report-match { border:1.5px solid var(--text); border-radius:22px; }
body[data-visual-style=illustrated] .story-stat,body[data-visual-style=illustrated] .story-ending-tag { border:1.5px solid var(--text); }
body[data-visual-style=illustrated] .utility-field input,body[data-visual-style=illustrated] .utility-stat { border:1.5px solid var(--text); background:var(--surface); }
```

- [x] **Step 3: 验证**

追加导入后运行 `node scripts/assert-theme-style.mjs illustrated` 和 `npx.cmd vitest run src/core/runtime-themes.test.ts`，预期 PASS。人工确认装饰不覆盖标题，圆角和贴纸只改变组件气质，不牺牲正文可读性。

### Task 8: 母版 04 — 极简现代风 modern

**Files:**
- Create: `src/core/runtime/themes/modern.css`
- Modify: `src/core/runtime/themes/index.ts`
- Test: `node scripts/assert-theme-style.mjs modern`

- [x] **Step 1: 运行缺失母版的失败断言**

运行 `node scripts/assert-theme-style.mjs modern`，预期因 `modern.css` 尚不存在而失败。

- [x] **Step 2: 实现 modern 完整基础母版**

创建 `modern.css`：

```css
body[data-visual-style=modern] { --visual-signature:"modern"; --radius:0px; --image-radius:0px; }
body[data-visual-style=modern] .screen { max-inline-size:64rem; border:0; background:transparent; padding-inline:0; }
body[data-visual-style=modern] h1 { font-size:clamp(2.4rem,1.5rem + 4vw,5.2rem); font-weight:650; letter-spacing:-.065em; line-height:.98; }
body[data-visual-style=modern] h2 { letter-spacing:-.025em; }
body[data-visual-style=modern] .subtitle { font-size:1em; font-weight:400; }
body[data-visual-style=modern] .quiz-front { border-top:1px solid var(--border); padding-top:22px; }
body[data-visual-style=modern] .quiz-front-copy > .meta { border:0; border-radius:0; background:transparent; padding-inline:0; }
body[data-visual-style=modern] button { border-radius:0; border-color:var(--text); }
body[data-visual-style=modern] .primary { background:var(--text); color:var(--background); }
body[data-visual-style=modern] .secondary { border-color:transparent; border-bottom-color:var(--text); }
body[data-visual-style=modern] .option { border:0; border-top:1px solid var(--border); border-radius:0; background:transparent; padding-inline:0; }
body[data-visual-style=modern] .option:has(input:checked) { border-color:var(--text); background:transparent; box-shadow:inset 3px 0 var(--text); padding-inline-start:12px; }
body[data-visual-style=modern] .option[data-index]::after { background:transparent; color:var(--text); }
body[data-visual-style=modern] .cover-frame { border:0; padding:0; background:transparent; }
body[data-visual-style=modern] progress { block-size:2px; background:var(--border); }
body[data-visual-style=modern] .dimension-spectrum { border:0; background:transparent; padding-inline:0; }
body[data-visual-style=modern] .report-match { border:0; border-bottom:1px solid var(--text); border-radius:0; background:transparent; padding-inline:0; }
body[data-visual-style=modern] .story-stat,body[data-visual-style=modern] .story-ending-tag { border:0; border-radius:0; background:transparent; padding-inline:0; }
body[data-visual-style=modern] .story-hud { justify-content:space-between; }
body[data-visual-style=modern] .utility-field input { border:0; border-bottom:1px solid var(--text); border-radius:0; background:transparent; padding-inline:0; }
body[data-visual-style=modern] .utility-stat { border:0; border-top:1px solid var(--border); border-radius:0; background:transparent; padding-inline:0; }
```

- [x] **Step 3: 验证**

追加导入后运行 `node scripts/assert-theme-style.mjs modern` 和 `npx.cmd vitest run src/core/runtime-themes.test.ts`，预期 PASS。检查黑白主题之外的用户改色仍生效，不得把文字全部硬编码成黑色。

### Task 9: 母版 05 — 日系杂志编辑风 kinfolk

**Files:**
- Create: `src/core/runtime/themes/kinfolk.css`
- Modify: `src/core/runtime/themes/index.ts`
- Test: `node scripts/assert-theme-style.mjs kinfolk`

- [x] **Step 1: 运行缺失母版的失败断言**

运行 `node scripts/assert-theme-style.mjs kinfolk`，预期因 `kinfolk.css` 尚不存在而失败。

- [x] **Step 2: 实现 kinfolk 完整基础母版**

创建 `kinfolk.css`：

```css
body[data-visual-style=kinfolk] { --visual-signature:"kinfolk"; --heading-weight:500; background-image:var(--background-image,linear-gradient(120deg,#ffffff24,transparent 55%)); }
body[data-visual-style=kinfolk] .screen { max-inline-size:60rem; border:0; background:transparent; padding-block:clamp(26px,6vw,64px); }
body[data-visual-style=kinfolk] .screen-intro .quiz-front { align-items:start; }
body[data-visual-style=kinfolk] .screen-intro .quiz-front-copy { border-top:1px solid var(--border); padding-top:30px; }
body[data-visual-style=kinfolk] h1 { font-weight:500; font-size:clamp(2rem,1.4rem + 2.5vw,3.6rem); letter-spacing:.08em; line-height:1.3; }
body[data-visual-style=kinfolk] .copy { line-height:1.95; }
body[data-visual-style=kinfolk] .cover-frame { border:0; padding:0; background:transparent; }
body[data-visual-style=kinfolk] .quiz-front-copy > .meta { border:0; border-radius:0; background:transparent; padding-inline:0; writing-mode:horizontal-tb; }
body[data-visual-style=kinfolk] button { border:0; border-bottom:1px solid var(--primary); border-radius:0; background:transparent; color:var(--primary); padding-inline:0; font-weight:500; }
body[data-visual-style=kinfolk] .option { border:0; border-bottom:1px solid var(--border); border-radius:0; background:transparent; padding-inline:0; }
body[data-visual-style=kinfolk] .option:has(input:checked) { color:var(--primary); background:color-mix(in srgb,var(--secondary) 6%,transparent); }
body[data-visual-style=kinfolk] .option[data-index]::after { border-radius:0; background:transparent; }
body[data-visual-style=kinfolk] progress { block-size:2px; }
body[data-visual-style=kinfolk] .dimension-spectrum { border:0; background:transparent; padding-inline:0; }
body[data-visual-style=kinfolk] .story-hud { border:0; border-bottom:1px solid var(--border); }
body[data-visual-style=kinfolk] .story-stat { border:0; border-radius:0; background:transparent; padding-inline:0; }
body[data-visual-style=kinfolk] .story-prose { line-height:2; }
body[data-visual-style=kinfolk] .utility-field input { border:0; border-bottom:1px solid var(--border); border-radius:0; background:transparent; padding-inline:0; }
body[data-visual-style=kinfolk] .utility-stat { border:0; border-top:1px solid var(--border); border-radius:0; background:transparent; padding-inline:0; }
@container(min-width:700px) { body[data-visual-style=kinfolk] .story-hud { padding-inline:16%; } }
```

- [x] **Step 3: 验证**

追加导入后运行 `node scripts/assert-theme-style.mjs kinfolk` 和 `npx.cmd vitest run src/core/runtime-themes.test.ts`，预期 PASS。重点与 `editorial` 对比：本主题应更慢、更生活化，标题不大胆压缩，线更轻、行距更舒展。

### Task 10: 母版 06 — 复古游戏像素风 pixel

**Files:**
- Create: `src/core/runtime/themes/pixel.css`
- Modify: `src/core/runtime/themes/index.ts`
- Test: `node scripts/assert-theme-style.mjs pixel`

- [x] **Step 1: 运行缺失母版的失败断言**

运行 `node scripts/assert-theme-style.mjs pixel`，预期因 `pixel.css` 尚不存在而失败。

- [x] **Step 2: 实现 pixel 完整基础母版**

创建 `pixel.css`：

```css
body[data-visual-style=pixel] { --visual-signature:"pixel"; --radius:0px; --image-radius:0px; }
body[data-visual-style=pixel] .screen { max-inline-size:52rem; border:3px solid var(--text); box-shadow:6px 6px 0 var(--text); }
body[data-visual-style=pixel] .screen::before { content:"CHARACTER_TEST.EXE"; display:block; margin:calc(var(--padding) * -1) calc(var(--padding) * -1) 24px; padding:7px 10px; background:var(--text); color:var(--surface); font:700 11px/1.4 var(--heading-font); letter-spacing:.08em; }
body[data-visual-style=pixel] h1 { font-family:var(--heading-font); font-size:clamp(1.7rem,1.2rem + 2vw,2.7rem); letter-spacing:-.05em; line-height:1.2; }
body[data-visual-style=pixel] button { border:2px solid var(--text); border-radius:0; box-shadow:3px 3px 0 var(--text); font-family:var(--heading-font); }
body[data-visual-style=pixel] button:active:not(:disabled) { transform:translate(2px,2px); box-shadow:1px 1px 0 var(--text); }
body[data-visual-style=pixel] .option { border:2px solid var(--text); border-radius:0; background:var(--surface); box-shadow:3px 3px 0 color-mix(in srgb,var(--text) 50%,transparent); }
body[data-visual-style=pixel] .option:has(input:checked) { outline:2px dashed var(--primary); outline-offset:-6px; }
body[data-visual-style=pixel] .option[data-index]::after { border:2px solid var(--text); border-radius:0; }
body[data-visual-style=pixel] .quiz-front-copy > .meta { border:2px solid var(--text); border-radius:0; font-family:var(--heading-font); }
body[data-visual-style=pixel] .cover-frame { border:3px double var(--text); }
body[data-visual-style=pixel] progress { block-size:12px; border:2px solid var(--text); background:repeating-linear-gradient(90deg,var(--surface) 0 12px,var(--background) 12px 14px); }
body[data-visual-style=pixel] .report-match,body[data-visual-style=pixel] .story-stat,body[data-visual-style=pixel] .story-ending-tag { border:2px solid var(--text); border-radius:0; }
body[data-visual-style=pixel] .dimension-track { border:1px solid var(--text); }
body[data-visual-style=pixel] .dimension-fill { background:repeating-linear-gradient(90deg,var(--primary) 0 8px,var(--secondary) 8px 10px); }
body[data-visual-style=pixel] .utility-field input,body[data-visual-style=pixel] .utility-stat { border:2px solid var(--text); border-radius:0; font-family:var(--heading-font); }
@media(prefers-reduced-motion:no-preference) { body[data-visual-style=pixel][data-motion=immersive] .screen { animation-timing-function:steps(3,end); } }
```

- [x] **Step 3: 验证**

追加导入后运行 `node scripts/assert-theme-style.mjs pixel` 和 `npx.cmd vitest run src/core/runtime-themes.test.ts`，预期 PASS。中文正文仍使用当前清晰字体，只有标题与标签使用等宽风格；不要下载像素中文字库。

### Task 11: 母版 07 — 星夜塔罗玄学风 tarot

**Files:**
- Create: `src/core/runtime/themes/tarot.css`
- Modify: `src/core/runtime/themes/index.ts`
- Test: `node scripts/assert-theme-style.mjs tarot`

- [x] **Step 1: 运行缺失母版的失败断言**

运行 `node scripts/assert-theme-style.mjs tarot`，预期因 `tarot.css` 尚不存在而失败。

- [x] **Step 2: 实现 tarot 完整基础母版**

创建 `tarot.css`：

```css
body[data-visual-style=tarot] { --visual-signature:"tarot"; --heading-weight:600; background-image:var(--background-image,radial-gradient(circle at 50% -10%,#584a7045,transparent 48%),radial-gradient(circle at 20% 80%,#b88a4412,transparent 35%)); }
body[data-visual-style=tarot] .screen { max-inline-size:54rem; border:1px solid var(--secondary); outline:1px solid color-mix(in srgb,var(--primary) 35%,transparent); outline-offset:-9px; }
body[data-visual-style=tarot] .screen::after { content:"✦"; position:absolute; left:50%; top:7px; transform:translateX(-50%); background:var(--surface); padding-inline:10px; color:var(--primary); }
body[data-visual-style=tarot] h1 { text-align:center; letter-spacing:.13em; font-weight:600; }
body[data-visual-style=tarot] .screen-intro .subtitle,body[data-visual-style=tarot] .screen-intro .copy { text-align:center; margin-inline:auto; }
body[data-visual-style=tarot] .screen-intro .quiz-front-copy > .meta { display:table; margin-inline:auto; border-color:var(--primary); border-radius:0; background:transparent; }
body[data-visual-style=tarot] .screen-intro .actions { justify-content:center; }
body[data-visual-style=tarot] button { border:1px solid var(--primary); border-radius:2px; letter-spacing:.08em; }
body[data-visual-style=tarot] .primary { background:var(--primary); color:var(--background); }
body[data-visual-style=tarot] .option { border:1px solid color-mix(in srgb,var(--primary) 60%,var(--border)); border-radius:2px; background:transparent; }
body[data-visual-style=tarot] .option:has(input:checked) { outline:1px solid var(--secondary); outline-offset:3px; background:color-mix(in srgb,var(--primary) 11%,transparent); }
body[data-visual-style=tarot] .option[data-index]::after { border:1px solid var(--primary); border-radius:50%; background:transparent; }
body[data-visual-style=tarot] .cover-frame { border:1px solid var(--primary); padding:9px; background:transparent; border-radius:48% 48% 3px 3px / 12% 12% 3px 3px; }
body[data-visual-style=tarot] progress { block-size:4px; }
body[data-visual-style=tarot] .report-match,body[data-visual-style=tarot] .story-ending-tag { display:table; margin-inline:auto; border-radius:0; background:transparent; }
body[data-visual-style=tarot] .story-hud { justify-content:center; }
body[data-visual-style=tarot] .story-stat { border:0; border-bottom:1px solid var(--primary); border-radius:0; background:transparent; }
body[data-visual-style=tarot] .dimension-spectrum,body[data-visual-style=tarot] .utility-stat { border:1px solid var(--primary); border-radius:0; background:transparent; }
body[data-visual-style=tarot] .utility-total { text-align:center; font-weight:500; }
```

- [x] **Step 3: 验证**

追加导入后运行 `node scripts/assert-theme-style.mjs tarot` 和 `npx.cmd vitest run src/core/runtime-themes.test.ts`，预期 PASS。确保问题页和工具页没有强制全部居中，只有序章、结局等仪式型区域居中。

### Task 12: 母版 08 — 多巴胺波普撞色风 dopamine

**Files:**
- Create: `src/core/runtime/themes/dopamine.css`
- Modify: `src/core/runtime/themes/index.ts`
- Test: `node scripts/assert-theme-style.mjs dopamine`

- [x] **Step 1: 运行缺失母版的失败断言**

运行 `node scripts/assert-theme-style.mjs dopamine`，预期因 `dopamine.css` 尚不存在而失败。

- [x] **Step 2: 实现 dopamine 完整基础母版**

创建 `dopamine.css`：

```css
body[data-visual-style=dopamine] { --visual-signature:"dopamine"; --heading-weight:900; background-image:var(--background-image,linear-gradient(105deg,transparent 72%,color-mix(in srgb,var(--secondary) 16%,transparent) 72%)); }
body[data-visual-style=dopamine] .screen { max-inline-size:56rem; border:2px solid var(--text); box-shadow:7px 7px 0 var(--text); }
body[data-visual-style=dopamine] .screen::after { content:"✳"; position:absolute; right:18px; top:12px; color:var(--secondary); font-size:2.5rem; line-height:1; transform:rotate(12deg); }
body[data-visual-style=dopamine] h1 { font-size:clamp(2.2rem,1.4rem + 4vw,4.4rem); font-weight:900; letter-spacing:-.06em; line-height:1; }
body[data-visual-style=dopamine] .quiz-front-copy > .meta { display:inline-block; border:2px solid var(--text); border-radius:0; background:var(--secondary); color:var(--surface); font-weight:800; transform:rotate(-2deg); }
body[data-visual-style=dopamine] button { border:2px solid var(--text); border-radius:4px; box-shadow:4px 4px 0 var(--text); font-weight:800; }
body[data-visual-style=dopamine] button:active:not(:disabled) { transform:translate(3px,3px); box-shadow:1px 1px 0 var(--text); }
body[data-visual-style=dopamine] .primary { border-color:var(--text); }
body[data-visual-style=dopamine] .option { border:2px solid var(--text); border-radius:5px; background:var(--surface); box-shadow:3px 3px 0 color-mix(in srgb,var(--text) 65%,transparent); }
body[data-visual-style=dopamine] .option:nth-child(even) { transform:rotate(.4deg); }
body[data-visual-style=dopamine] .option:has(input:checked) { border-color:var(--text); background:color-mix(in srgb,var(--secondary) 18%,var(--surface)); box-shadow:4px 4px 0 var(--text); }
body[data-visual-style=dopamine] .option[data-index]::after { border:2px solid var(--text); border-radius:0; }
body[data-visual-style=dopamine] .cover-frame { border:2px solid var(--text); box-shadow:5px 5px 0 var(--secondary); transform:rotate(-1deg); }
body[data-visual-style=dopamine] progress { block-size:12px; border:2px solid var(--text); background:var(--surface); }
body[data-visual-style=dopamine] .report-match,body[data-visual-style=dopamine] .story-stat,body[data-visual-style=dopamine] .story-ending-tag { border:2px solid var(--text); border-radius:0; box-shadow:3px 3px 0 var(--text); }
body[data-visual-style=dopamine] .dimension-spectrum { border:2px solid var(--text); border-radius:0; box-shadow:4px 4px 0 var(--text); }
body[data-visual-style=dopamine] .utility-field input,body[data-visual-style=dopamine] .utility-stat { border:2px solid var(--text); border-radius:0; background:var(--surface); }
```

- [x] **Step 3: 验证**

追加导入后运行 `node scripts/assert-theme-style.mjs dopamine` 和 `npx.cmd vitest run src/core/runtime-themes.test.ts`，预期 PASS。移动端若选项倾斜导致视觉拥挤，应只去掉旋转，不得缩小点击区域。

### Task 13: 母版 09 — 莫兰迪疗愈自然风 botanical

**Files:**
- Create: `src/core/runtime/themes/botanical.css`
- Modify: `src/core/runtime/themes/index.ts`
- Test: `node scripts/assert-theme-style.mjs botanical`

- [x] **Step 1: 运行缺失母版的失败断言**

运行 `node scripts/assert-theme-style.mjs botanical`，预期因 `botanical.css` 尚不存在而失败。

- [x] **Step 2: 实现 botanical 完整基础母版**

创建 `botanical.css`：

```css
body[data-visual-style=botanical] { --visual-signature:"botanical"; --heading-weight:500; background-image:var(--background-image,radial-gradient(ellipse at 95% 0%,#55716324,transparent 40%),radial-gradient(ellipse at 0% 100%,#a4b8ac26,transparent 44%)); }
body[data-visual-style=botanical] .screen { max-inline-size:58rem; border:0; background:color-mix(in srgb,var(--surface) 78%,transparent); box-shadow:0 24px 60px color-mix(in srgb,var(--secondary) 13%,transparent); }
body[data-visual-style=botanical] .screen::before { content:""; position:absolute; right:-20px; top:-30px; width:145px; height:180px; border:1px solid color-mix(in srgb,var(--primary) 30%,transparent); border-radius:48% 52% 35% 65%; transform:rotate(28deg); }
body[data-visual-style=botanical] h1 { font-weight:500; letter-spacing:.055em; line-height:1.35; }
body[data-visual-style=botanical] .copy { line-height:1.9; }
body[data-visual-style=botanical] .cover-frame { border:0; padding:0; background:transparent; border-radius:42% 42% var(--image-radius) var(--image-radius) / 16% 16% var(--image-radius) var(--image-radius); }
body[data-visual-style=botanical] .quiz-front-copy > .meta { border:0; background:transparent; padding-inline:0; color:var(--primary); }
body[data-visual-style=botanical] button { border:1px solid var(--primary); border-radius:999px; font-weight:500; }
body[data-visual-style=botanical] .primary { box-shadow:0 6px 16px color-mix(in srgb,var(--primary) 16%,transparent); }
body[data-visual-style=botanical] .option { border:0; border-bottom:1px solid color-mix(in srgb,var(--primary) 25%,var(--border)); border-radius:0; background:transparent; }
body[data-visual-style=botanical] .option:has(input:checked) { border-color:var(--primary); background:color-mix(in srgb,var(--primary) 8%,transparent); }
body[data-visual-style=botanical] .option[data-index]::after { border:1px solid var(--primary); border-radius:50% 50% 50% 0; background:transparent; }
body[data-visual-style=botanical] progress { block-size:5px; }
body[data-visual-style=botanical] .dimension-track { block-size:5px; }
body[data-visual-style=botanical] .dimension-fill { background:var(--primary); }
body[data-visual-style=botanical] .report-match,body[data-visual-style=botanical] .story-stat,body[data-visual-style=botanical] .story-ending-tag { border:0; border-bottom:1px solid var(--primary); border-radius:0; background:transparent; }
body[data-visual-style=botanical] .story-prose { line-height:1.95; }
body[data-visual-style=botanical] .utility-field input { border:0; border-bottom:1px solid var(--primary); border-radius:0; background:transparent; }
body[data-visual-style=botanical] .utility-stat { border:0; border-top:1px solid var(--primary); border-radius:0; background:transparent; }
body[data-visual-style=botanical] .dimension-spectrum { border:0; background:transparent; }
```

- [x] **Step 3: 验证**

追加导入后运行 `node scripts/assert-theme-style.mjs botanical` 和 `npx.cmd vitest run src/core/runtime-themes.test.ts`，预期 PASS。装饰有机框不得越过屏幕边界产生横向滚动； `.screen` 未 `overflow:clip` 时给该母版补 `overflow:clip`，同时伪元素不能捕获点击。

### Task 14: 母版 10 — 霓虹终端科技风 cyber

**Files:**
- Create: `src/core/runtime/themes/cyber.css`
- Modify: `src/core/runtime/themes/index.ts`
- Test: `node scripts/assert-theme-style.mjs cyber`

- [x] **Step 1: 运行缺失母版的失败断言**

运行 `node scripts/assert-theme-style.mjs cyber`，预期因 `cyber.css` 尚不存在而失败。

- [x] **Step 2: 实现 cyber 完整基础母版**

创建 `cyber.css`：

```css
body[data-visual-style=cyber] { --visual-signature:"cyber"; --radius:0px; --image-radius:0px; background-image:var(--background-image,linear-gradient(#28445c2e 1px,transparent 1px),linear-gradient(90deg,#28445c2e 1px,transparent 1px)); background-size:auto,32px 32px,32px 32px; }
body[data-visual-style=cyber] .screen { max-inline-size:62rem; border:1px solid var(--border); box-shadow:inset 0 0 0 1px #0e9f8814; }
body[data-visual-style=cyber] .screen::before { content:"NEXUS / IDENTITY SCAN                         ● ONLINE"; display:block; white-space:pre; overflow:hidden; margin:calc(var(--padding) * -1) calc(var(--padding) * -1) 22px; padding:8px 12px; border-bottom:1px solid var(--border); color:var(--primary); background:color-mix(in srgb,var(--surface) 85%,var(--background)); font:10px/1.4 var(--heading-font); }
body[data-visual-style=cyber] h1 { font-family:var(--heading-font); letter-spacing:-.045em; }
body[data-visual-style=cyber] h1::after { content:"_"; color:var(--primary); }
body[data-visual-style=cyber] .meta,body[data-visual-style=cyber] .question-progress { font-family:var(--heading-font); letter-spacing:.04em; }
body[data-visual-style=cyber] button { border:1px solid var(--primary); border-radius:0; font-family:var(--heading-font); letter-spacing:.03em; }
body[data-visual-style=cyber] .primary { box-shadow:inset 0 -3px #0002; }
body[data-visual-style=cyber] .option { border:1px solid var(--border); border-radius:0; background:color-mix(in srgb,var(--surface) 90%,var(--background)); }
body[data-visual-style=cyber] .option:has(input:checked) { border-color:var(--primary); box-shadow:inset 3px 0 var(--primary); }
body[data-visual-style=cyber] .option[data-index]::after { border:1px solid var(--border); border-radius:0; font-family:var(--heading-font); }
body[data-visual-style=cyber] .quiz-front-copy > .meta { border:1px solid var(--border); border-radius:0; background:transparent; font-family:var(--heading-font); }
body[data-visual-style=cyber] .cover-frame { border:1px solid var(--border); padding:6px; background:var(--background); }
body[data-visual-style=cyber] progress { block-size:8px; border:1px solid var(--border); background:var(--background); }
body[data-visual-style=cyber] progress::-webkit-progress-value { background:repeating-linear-gradient(90deg,var(--primary) 0 14px,transparent 14px 16px); }
body[data-visual-style=cyber] .dimension-spectrum { border:1px solid var(--border); border-radius:0; background:var(--background); }
body[data-visual-style=cyber] .dimension-fill { background:repeating-linear-gradient(90deg,var(--primary) 0 10px,var(--secondary) 10px 12px); }
body[data-visual-style=cyber] .report-match,body[data-visual-style=cyber] .story-stat,body[data-visual-style=cyber] .story-ending-tag { border:1px solid var(--primary); border-radius:0; background:transparent; font-family:var(--heading-font); }
body[data-visual-style=cyber] .story-hud { padding:8px 10px; border:1px solid var(--border); background:var(--background); }
body[data-visual-style=cyber] .utility-field input,body[data-visual-style=cyber] .utility-stat { border:1px solid var(--border); border-radius:0; background:var(--background); font-family:var(--heading-font); }
body[data-visual-style=cyber] .utility-total { font-family:var(--heading-font); letter-spacing:-.05em; }
```

注意 `background-size` 与自定义 `--background-image` 的组合：当 `body[style]` 存在用户背景时，补规则 `body[data-visual-style=cyber][style]{background-size:cover;}`，避免上传背景被按网格尺寸重复。

- [x] **Step 3: 验证十套装配测试**

追加导入后运行：

```sh
npm.cmd run runtime
npx.cmd vitest run src/core/runtime-themes.test.ts
```

预期：cyber 母版结构断言、十套全量结构断言和 `npm.cmd run build` 均 PASS，TypeScript 与 Vite 构建通过。

### Task 15: 增加 10 套 × 3 引擎 × 双视口的视觉回归脚本

**Files:**
- Create: `scripts/theme-visual-browser.mjs`
- Modify: `package.json:7-16`
- Modify: `src/core/runtime-themes.test.ts`
- Verify: `scripts/assert-theme-style.mjs`

- [x] **Step 1: 验证全部母版结构并保留 runtime 单元断言**

运行 `node scripts/assert-theme-style.mjs all`，确认 base 与十份 CSS 源文件均有正确作用域、签名、组件覆盖且无外链，同时 `themes/index.ts` 按固定顺序聚合所有样式。然后运行 `npx.cmd vitest run src/core/runtime-themes.test.ts`，验证三个引擎的生成播放器都设置 `data-visual-style`。

- [x] **Step 2: 创建完整浏览器脚本**

创建 `scripts/theme-visual-browser.mjs`：

```js
import assert from 'node:assert/strict'
import { access, mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { assertThemeStyle } from './theme-style-assertions.mjs'

const candidates = [process.env.CHROME_PATH, process.env.EDGE_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome','/usr/bin/chromium'].filter(Boolean)
let executablePath
for (const candidate of candidates) {
  try { await access(candidate); executablePath = candidate; break } catch {}
}
assert.ok(executablePath, '找不到 Chrome/Edge，请设置 CHROME_PATH 或 EDGE_PATH。')
const browser = await chromium.launch({ executablePath, headless: true })
const fixtures = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom' })
const reviewDir = process.env.FACTORY_THEME_REVIEW || join(process.cwd(),'output','theme-review')
await mkdir(reviewDir, { recursive: true })
const errors = []
const externalRequests = []

try {
  const { themes } = await fixtures.ssrLoadModule('/src/data/themes/index.ts')
  for (const theme of themes) {
    const source = await readFile(new URL(`../src/core/runtime/themes/${theme.styleId}.css`, import.meta.url), 'utf8')
    assertThemeStyle(theme.styleId, source)
  }
  const { migrateQuiz } = await fixtures.ssrLoadModule('/src/core/project.ts')
  const { sampleProduct } = await fixtures.ssrLoadModule('/src/data/demo/index.ts')
  const { lanternProduct } = await fixtures.ssrLoadModule('/src/data/templates/story.ts')
  const { budgetProduct } = await fixtures.ssrLoadModule('/src/data/templates/utility.ts')
  const { buildProductHtml } = await fixtures.ssrLoadModule('/src/core/export.ts')
  const samples = { quiz: migrateQuiz(sampleProduct()), story: lanternProduct(), utility: budgetProduct() }
  const stateCommands = {
    quiz: [['intro','mpf:reset','.screen-intro'],['start','mpf:content','.screen-start'],['question','mpf:choice','.screen-question'],['result','mpf:result','.screen-result']],
    story: [['intro','mpf:reset','.screen-intro'],['content','mpf:content','.screen-story'],['choice','mpf:choice','.story-choices'],['result','mpf:result','.screen-result']],
    utility: [['input','mpf:reset','.utility-form'],['result','mpf:result','.utility-outcome[data-state=ready]']],
  }
  const detailed = process.env.FACTORY_THEME_FULL === '1'
  for (const [device, viewport] of Object.entries({ phone:{width:360,height:800}, desktop:{width:1280,height:900} })) {
    const page = await browser.newPage({ viewport, deviceScaleFactor: 1, reducedMotion: 'reduce' })
    page.on('pageerror', error => errors.push(error.message))
    page.on('request', request => { if (/^https?:/.test(request.url())) externalRequests.push(request.url()) })
    for (const theme of themes) {
      for (const [engineId, product] of Object.entries(samples)) {
        await page.setContent('<style>html,body{margin:0}iframe{border:0;width:100vw;height:100vh;display:block}</style><iframe id="stage"></iframe>')
        const html = buildProductHtml({ ...product, theme: structuredClone(theme) })
        await page.locator('#stage').evaluate((frame, source) => { frame.srcdoc = source }, html)
        const frame = page.frames().find(item => item !== page.mainFrame())
        assert.ok(frame)
        await frame.waitForSelector(`body[data-visual-style="${theme.styleId}"]`)
        const states = detailed || ['archive','dopamine','cyber'].includes(theme.id) ? stateCommands[engineId] : [stateCommands[engineId][0]]
        for (const [stage, command, selector] of states) {
          await page.evaluate(value => document.querySelector('#stage').contentWindow.postMessage(value,'*'), command)
          await frame.waitForSelector(selector)
          await frame.evaluate(async () => {
            await document.fonts.ready
            await Promise.all([...document.images].map(image => image.complete ? Promise.resolve() : new Promise(resolve => { image.onload = image.onerror = resolve })))
          })
          const size = await frame.evaluate(() => ({ viewport:innerWidth, content:document.documentElement.scrollWidth }))
          assert.ok(size.content <= size.viewport, `${theme.id}/${engineId}/${device}/${stage} 横向溢出：${size.content}>${size.viewport}`)
          await page.screenshot({ path:join(reviewDir,`${theme.id}-${engineId}-${device}-${stage}.png`), animations:'disabled' })
        }
      }
    }
    await page.close()
  }
  assert.deepEqual(errors, [])
  assert.deepEqual(externalRequests, [])
  console.log(`主题视觉浏览器回归通过，截图目录：${reviewDir}`)
} finally {
  await fixtures.close()
  await browser.close()
}
```

- [x] **Step 3: 接入 npm 脚本但保留独立执行入口**

把 `package.json` 的脚本改为：

```json
"test:themes": "node scripts/theme-visual-browser.mjs",
"test:browser": "node scripts/browser-test.mjs && node scripts/engine-browser.mjs && node scripts/v3-browser.mjs && node scripts/theme-visual-browser.mjs"
```

保留其它脚本不变。

- [x] **Step 4: 运行快速和完整矩阵**

先生成 runtime 和生产构建，再运行：

```sh
npm.cmd run runtime
npx.cmd vitest run src/core/runtime-themes.test.ts
npm.cmd run test:themes
```

预期：60 个首页组合无横向溢出、无页面错误、无 HTTP 请求；archive/dopamine/cyber 额外覆盖所有页面状态。

全量视觉审查：

```sh
$env:FACTORY_THEME_FULL='1'
npm.cmd run test:themes
```

PowerShell 设置后生成全部状态截图。完成后可用 `Remove-Item Env:FACTORY_THEME_FULL` 清理当前进程环境变量。逐张检查输出目录，不得只依据退出码宣称设计通过。

### Task 16: 整理编辑控件分组并补齐工作台视觉回归

**Files:**
- Create: `src/components/theme-controls.test.tsx`
- Modify: `src/components/product-fields.tsx:72-110`
- Modify: `scripts/browser-test.mjs:89`
- Modify: `scripts/engine-browser.mjs:102,125,157-323`
- Modify: `scripts/theme-visual-browser.mjs`
- Modify: `src/workspace.css`（仅在真实截图证明需要时做局部间距调整）

- [x] **Step 1: 收紧现有浏览器测试的播放器 iframe 选择器**

缩略卡片会新增 iframe，旧测试不能再使用宽泛的 `frameLocator('iframe')`。在 `scripts/browser-test.mjs` 与 `scripts/engine-browser.mjs` 中，将上述 Files 标出的所有通用播放器 frameLocator 统一改为：

```js
page.frameLocator('iframe[title="可交互产品预览"]')
```

例如：

```js
const frame = page.frameLocator('iframe[title="可交互产品预览"]')
const player = page.frameLocator('iframe[title="可交互产品预览"]')
const tool = page.frameLocator('iframe[title="可交互产品预览"]')
```

在 `ThemeThumbnail` 中保持 `title=""` 和 `aria-hidden="true"`，因此缩略图不会被这些选择器命中。只收紧播放器定位，不改测试的操作步骤、输入数据或断言结果。

- [x] **Step 2: 将一个大面板拆成职责明确的两块**

保留“颜色与基础样式”中的颜色、字号、圆角、字体、卡片、按钮、结果卡片、封面样式和背景图。将 `ThemeControls` 中“设计令牌”的 Panel 改为“排版与组件”，保留次级文字和语义色、标题字体、字重、行高、页面宽度、间距、输入框、排版样式、选择样式、进度条和弹窗。

在组件末尾新增第三个 Panel：

```tsx
<Panel title="纹理与动效" description="主题纹理只在未上传自定义背景时生效；系统减少动态效果设置优先。">
  <div className="form-grid">
    <SelectField label="背景纹理" value={theme.tokens.texture} choices={ [['none','纯色'],['paper','纸面'],['tiles','方格'],['aura','弥散光晕'],['dots','手账点阵'],['grid','精密网格']] } onChange={value => token('texture', value as Tokens['texture'])} />
    <SelectField label="阴影" value={theme.tokens.shadow} choices={ [['auto','跟随卡片'],['soft','柔和'],['offset','波普立体'],['none','关闭']] } onChange={value => token('shadow', value as Tokens['shadow'])} />
    <SelectField label="页面动效" value={theme.tokens.motion} choices={ [['none','关闭'],['gentle','轻量'],['immersive','沉浸']] } onChange={value => token('motion', value as Tokens['motion'])} />
  </div>
</Panel>
```

确保旧的“设计令牌” Panel 中删除这三个重复控件，同一字段只出现一个编辑入口。

- [x] **Step 3: 给浏览器脚本增加工作台选择器断言**

在浏览器脚本完成播放器矩阵后、关闭最后的 `page` 前不要强行复用已关闭页面；另建 `workbench` 页面，使用现有 Vite preview 或复用项目 `scripts/browser-nav.mjs` 的 `workspacePage` 导航方式进入视觉主题页。应加入以下核心断言（代码需放入已启动工作台 preview 的作用域，工作台首页地址来自 `preview().resolvedUrls.local[0]`）：

```js
await workbench.goto(home)
await workspacePage(workbench, '视觉主题')
await workbench.locator('.library-option').first().waitFor()
assert.equal(await workbench.locator('.library-option').count(), 10)
assert.equal(await workbench.locator('.library-option .theme-thumbnail iframe').count(), 10)
assert.equal(await workbench.locator('.library-swatches').count(), 0)
await workbench.locator('.library-option').nth(1).click()
await workbench.locator('.library-preview iframe').first().waitFor()
assert.equal(await workbench.locator('.library-option[aria-pressed=true]').count(), 1)
await workbench.screenshot({ path: join(reviewDir,'workbench-theme-center.png'), fullPage:true, animations:'disabled' })
```

如果该脚本目前只有 middleware Vite 而没有 HTTP preview，在同一任务导入 Vite `preview`，于 `try` 中创建 `const app = await preview({ preview:{host:'127.0.0.1',port:0,strictPort:true} })`，从 `app.resolvedUrls.local[0]` 得到 `home`，并在 `finally` 中 `await app.httpServer.close()`。运行前必须已有 `dist/`，由下一步的 `npm.cmd run build` 保证。

- [x] **Step 4: 检查产品编辑选择器**

在同一 `workbench` 页面打开现有示例产品，导航到“视觉主题”，断言：

```js
assert.ok(await workbench.locator('.preset .theme-thumbnail iframe').count() >= 10)
assert.equal(await workbench.locator('.preset-colors').count(), 0)
await workbench.screenshot({ path:join(reviewDir,'workbench-product-presets.png'), fullPage:true, animations:'disabled' })
```

实际导航可复用 `page.getByRole('button',{name:/编辑 前世档案馆/})` 和 `getByRole('button',{name:'视觉主题',exact:true})`。若示例初始数据环境不同，使用导入现有产品的方式，不得修改生产逻辑来迎合测试。

- [x] **Step 5: 编译并视觉确认工作台**

运行：

```sh
npm.cmd run build
npm.cmd run test:themes
```

预期：脚本 PASS；`workbench-theme-center.png` 和 `workbench-product-presets.png` 中卡片不溢出，当前主题清楚，主题名不遮挡缩略图。

### Task 17: 文档同步、完整回归与最终视觉验收

**Files:**
- Modify: `README.md:81-88`
- Modify: `V3.md:56-62`
- Review: `output/theme-review/*.png`

- [x] **Step 1: 更新主题文档**

将 README 中仍写“六套内置主题”的旧描述更新为“十套内置主题”，并补充以下说明：

```md
十套内置主题不只包含配色，还分别定义封面编排、组件外形、结果页与装饰语言。主题记录中的 `styleId` 标识视觉母版：复制或另存内置主题时保留该字段，旧自定义主题缺失该字段时使用通用播放器样式，不会被强制套用内置版式。

视觉主题页和产品编辑器使用同一个沙箱播放器生成主题缩略图。三种引擎、手机与桌面预览以及离线 HTML 共用同一套母版 CSS；装饰不依赖在线字体或外部图片。分享 PNG 继续使用现有 Canvas 版式与主题令牌。
```

在 V3 的测试说明中补充：

```md
| `npm run test:themes` | 十套主题、三种引擎、手机与桌面视口、代表性页面状态、真实主题缩略选择器；设置 `FACTORY_THEME_FULL=1` 检查全部页面状态并输出截图。 |
```

- [x] **Step 2: 运行单元测试与类型构建**

运行：

```sh
npm.cmd test
npm.cmd run build
```

预期：全部 PASS，无 TypeScript 错误。若 Node 低于 22.12.0，不得用删除测试、修改 engines 或跳过脚本的方式伪造通过结果。

- [x] **Step 3: 运行现有浏览器回归和新增回归**

确保本机 Chrome 或 Edge 可用，然后运行：

```sh
npm.cmd run test:browser
```

预期：旧浏览器测试、三引擎测试、V3 测试和主题矩阵全部 PASS；离线 HTML 无网络请求，PNG 保持 1080 × 1440。

- [x] **Step 4: 全量截图验收**

运行：

```sh
$env:FACTORY_THEME_FULL='1'
npm.cmd run test:themes
```

人工按设计文档第 4、5、9、10 节逐项检查全部截图。重点排查：

- 每套开始页、题目/行动/表单、结果页都能辨认同一视觉语言；
- 10 套隐藏在主题名后不只是颜色不同；
- 深色主题文字/焦点清楚，浅色主题没有对比不足；
- 手机 360px 无横向滚动、遮挡、固定高度裁切；
- 上传背景图时用户图片优先；
- `prefers-reduced-motion: reduce` 下没有非必要动效；
- 所有操作仍可键盘到达，主题缩略 iframe 不进入 Tab 顺序。

- [x] **Step 5: 最终交接报告**

最终报告只包含已完成事实，列出：修改文件、运行的命令及真实结果、截图目录、10 套主题人工检查记录、仍存在的限制。若有某个主题或浏览器未验证，必须明确写“未验证”，不得写“全部完成”。

---

## 实施者最终自检

- `styleId` 与实例 `id` 没有混用；自定义旧主题回退 `custom`。
- 没有按主题写播放器 JavaScript 分支；没有手改 generated 文件后又忘记重新生成。
- 母版 CSS 顺序在通用和引擎 CSS 后，所有选择器均限定 `data-visual-style`。
- 10 套 CSS 全部聚合，不能只存在于磁盘而未进入导出。
- 上传背景图优先，所有装饰可离线运行。
- 主题中心与产品编辑都使用真实 iframe 缩略图，旧色块类已删除。
- 三引擎、双视口、代表性状态和完整状态矩阵均据实际命令结果记录。
- 没有把“CSS 编译通过”当作“视觉设计通过”。
