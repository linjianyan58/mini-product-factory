# Mini Product Factory V3 · 数字产品工厂

用工作台制作互动测试、分支剧情和计算工具。三种产品都可以实时试用、检查配置并导出为一个 HTML 文件。

V3 增加系列规划、批量生成和审核、局部 AI 优化、自动化质检、营销素材、版本交付与经营复盘。使用流程、数据结构和测试记录见 [V3 工作台说明](V3.md)。

「灵感策划」使用设置中的策划方案模型。输入方向、目标人群和渠道，比较三个单品或系列方案及其验证建议。方案保存在服务器，可一键创建系列或转入批量生产的待开始任务。两者都创建时会自动关联。

已有系列可在「产品系列 → AI 单品策划」按系列介绍规划 1–12 个单品。规划会参考视觉主题、现有产品和待生产方案。保存后可查看、转入关联的批量任务，或生成新一轮方案。

## 启动、构建与测试

安装 Node.js 22.12+ 和 npm。在 Windows PowerShell 中，若执行策略拦截 `npm.ps1`，可使用 `npm.cmd`。

```sh
npm ci
npm run dev
npm test
npm run build
npm run test:browser
npm run test:themes
```

开发入口默认为 `http://127.0.0.1:5173`，静态预览数据仅在当前页面内试用。生产使用 Node 服务和 SQLite。服务器库为空时，原浏览器登录后会自动迁移可读取的旧数据。有服务器数据时，可在设置中合并旧库。同一个登录账户可跨设备继续使用。买家交付文件支持双击打开。

## 服务器部署与持久化密钥

以 `admin` 登录后，进入「设置 → 服务器 API Key」。同一次保存只更新填写的字段，切换供应商、换设备及重启服务后仍使用服务器保存的密钥。配置文件和 SQLite 数据库的路径分别由 `FACTORY_MODEL_STATE_PATH`、`FACTORY_WORKSPACE_PATH` 指定，均使用发布目录外的私有持久目录。

「设置 → 修改密码」可以用当前密码换成至少 8 位的新密码。服务器保存密码校验值，当前设备会获得新的会话，其他设备重新登录后可继续使用。网页修改过的密码优先于部署时的初始密码。

工作台会话有效期为 7 天，刷新页面和服务器重启后均可继续使用。服务端已将产品按单条记录拆分并配合前端 IndexedDB 本地镜像与 SHA-256 清单做增量同步：刷新时先校验轻量清单，内容未变的记录和产品直接复用本地缓存，仅下载有差异的项目；修改单个产品时也仅增量提交变更项。退出登录时自动清理本地镜像缓存。

需要让 AI 密钥跨刷新、设备和服务重启保留时，使用本项目的 Node 工作台服务。服务器依次执行以下步骤。

1. 运行 `npm ci` 与 `npm run build`。
2. 将 `.env.server.example` 复制为 `.env.server`，设置部署路径和至少 8 位的 `FACTORY_ADMIN_PASSWORD`。服务器工作区登录用户名为 `admin`。供应商 Key 可在登录后从网页填写。
3. 运行 `npm start`。默认监听 `127.0.0.1:4173`，公网访问时由 HTTPS 反向代理转发整个工作台，并保留原请求的 Host。请使用托管服务进程的方式运行，修改 `.env.server` 后重启服务生效。

`.env.server` 由 Git 忽略，可以使用服务器的持久目录或进程环境变量管理。服务端只向网页公布已配置的服务商和模型。浏览器使用工作台同源接口发起请求，实际密钥由服务端附加并发送至选定服务商。服务只发布 `dist/` 内的前端构建文件，导出的 HTML 和 JSON 无需运行此服务。若使用 Vite 开发服务器或仅部署静态前端，可继续用会话级本地接口设置。

在生产构建后可运行 `npm run test:server`。测试使用模拟上游覆盖登录、生产静态入口、固定模型配置、服务重启后生成和离线封面。

测试脚本使用本机 Chrome 和 Edge。若浏览器安装在其他位置，请设置 `CHROME_PATH` 或 `EDGE_PATH`。浏览器测试需要先构建 `dist/`。设置 `FACTORY_EXAMPLE` 为一个 HTML 路径可保存测试示例，设置 `FACTORY_OUTPUT` 为目录可保存剧情和工具示例。

| 离线示例 | 操作 |
| --- | --- |
| [前世档案馆](output/前世档案馆.html) | 完成 12 道题，查看结果并保存分享 PNG |
| [雾港最后一盏灯](output/雾港最后一盏灯.html) | 选择行动，让不同勇气值触发两个结局 |
| [周末旅行预算](output/周末旅行预算.html) | 调整目标预算，查看余额、分类和范围图 |

## 目录与 Engine Registry

| 路径 | 职责 |
| --- | --- |
| `src/core/project.ts` | V2 产品外壳、引擎配置校验、V1 迁移、项目副本 |
| `src/core/engines/`、`src/components/engine-editors.tsx` | 引擎定义、发布逻辑、编辑模块及模拟面板注册 |
| `src/core/runtime/` | 三个播放器入口、共享 DOM 和主题适配、PNG |
| `src/core/export.ts`、`src/core/qa.ts` | 统一 HTML 装配、资源与引擎检查 |
| `src/data/demo/`、`src/data/templates/`、`src/data/themes/` | 示例数据、模板、主题与设计令牌 |
| `src/pages/`、`src/components/` | 工作台、剧情画布、各类编辑器及资源中心 |
| `src/services/` | IndexedDB、主题/模板管理、可选 API 传输 |
| `scripts/` | 播放器打包与浏览器回归脚本 |

在 `registry.ts` 注册一个新引擎，映射键即 `engineId`。每个 `EngineDefinition<C>` 提供 `name`、`description`、`version`、`schema`（Zod）、`defaults()`、`validate()`、`images()`、`summary()`、打包的 `runtime` 和可选 `styles`。在编辑注册表补充该引擎的章节、编辑组件和可选模拟器。运行入口可放在 `src/core/runtime/*.entry.ts`，构建脚本自动打包。播放器从共享函数读取 `{ info, theme, config }`，并通过 `mpf:reset`、`mpf:content`、`mpf:choice`、`mpf:result` 响应 iframe 的预览命令。

项目保存格式为 `{ schemaVersion: 2, id, engineId, engineVersion, createdAt, updatedAt, status, info, theme, config }`。图片采用 Data URL，内嵌在所属的产品字段中。V1 导入和原 IndexedDB 产品库会在读取时迁移，保留产品 ID、主题、状态、题目和结果。用户编辑并保存后写入 V2 格式。

## 三种引擎的配置

### 互动测试

`config` 包含 `questions[]`、`dimensions[]`、`results[]`、`reportLabels`。选项的 `scores`、结果的 `profile` 和 `weights` 均以维度 ID 为键。评分按每题的可达范围归一化，固定维度所得为 50，使用每个结果各自的加权绝对距离匹配，同分按结果数组顺序决定。

### 互动剧情

`config` 包含 `startId`、`variables[]` 和 `nodes[]`。变量有 ID、名称和数值初值。节点类型为 `start`、`scene`、`choice`、`condition`、`ending`。标题、正文、配图和画布位置都存在节点上。开始和普通节点使用 `next`，行动用 `options[].next` 跳转，并按 `changes` 加减变量。条件节点顺序检查 `rules[]` 中的变量、比较符和阈值，第一条命中即跳转，未命中使用 `next`。结局正文可保存为分享图。

在「剧情流程」可拖动节点、平移缩放、适配全图，通过属性区的连线按钮选择目标。发布检查区分断开的引用、结构不可达结局、根据实际变量不可达的结局和循环，并能展示已找到的结局路径。

### 实用工具

`config` 包含 `fields[]`、`formulas[]` 和 `output`。支持文本、数字、单选、多选、滑块、日期和开关。数值可配置单位、默认值和范围。公式通过 AST 解析求值，步骤按依赖排序，支持算术、比较、逻辑、`if` 和受支持的数值、日期、文本及列表函数。选项在公式里以计算值参与，多选作为数值列表。分类按左闭右开的区间匹配，空端点表示无界。输出可配置等级、颜色、说明、建议、范围图和 PNG。

## 主题与模板

主题中心提供十套内置主题和独立的自定义主题库，可新建、复制、编辑、设为默认、导入导出，并用三种实际播放器体验不同页面。十套主题不仅有不同配色，还分别定义封面编排、组件外形、结果页与装饰语言。主题记录的 `styleId` 标识视觉母版：复制或另存内置主题时会保留，旧自定义主题缺少该字段时使用通用样式，不会被强制套用内置版式。

视觉主题页和产品编辑器使用同一个沙箱播放器生成缩略预览。三种引擎、手机与桌面预览及离线 HTML 共用同一母版 CSS；装饰不依赖在线字体或外部图片。分享 PNG 继续使用现有 Canvas 版式与主题令牌。

模板库保留七套完整配置，覆盖 3 套测试、2 套故事、2 套工具。模板可按引擎和类别查找，详情使用真实播放器。可以使用模板创建副本、将产品另存为模板、复制和编辑自己的模板，并导入导出结构化 JSON。模板记录包含名称、类别、描述、版本和完整产品配置。

## AI 产品配置助手

在「新建产品」输入一句话，配置文字模型后点击「生成并填充产品」。模型选择引擎、填写产品资料、该引擎的交互内容及结果、匹配主题并写好封面提示词。配置通过 Schema 和发布检查后会自动以新草稿打开，可继续修改每一栏。如果首次响应未通过校验，系统会让模型根据错误修正一次。无需配置 API 的工作方式也在创建页，可复制提示词并粘贴返回的 JSON。

「基础信息」的封面区可以编辑和复制封面提示词，上传外部生成的图片，也可以接入图片模型后点击「生成并插入封面」。默认使用 Agnes Image 2.5 Flash 的 1K、3:2 档位，并按文生图协议请求 Base64。自定义 Images Generations 可使用 1536 × 1024 横图并需返回 `data[0].b64_json`。经浏览器解码的图会内嵌到项目中供预览和离线导出。封面提示词留在编辑项目和 JSON 备份里。[Agnes 文生图文档](https://wiki.agnes-ai.cn/zh-Hans/docs/agnes-image-25-flash) · [OpenAI Images API](https://developers.openai.com/api/reference/resources/images/methods/generate)

「基础信息」的「一键补图」会智能筛选确实需要配图的位置并生成可勾选清单（测试的普通文字选项默认跳过，题目图按画面感按需保留，必要视觉选项会自动识别或可手动勾选；配置文字模型后也可用「AI 智能规划」进一步判定），仅对勾选的位置调用图片模型。原有图片和生成期间手动上传的图片会保留，各题和选项的手动上传入口也继续保留。支持中途停止、继续补图和单独重试失败项。遇到限流或鉴权问题会暂停剩余请求。

顶栏的「AI 配置助手」仍可用于核对差异、为已有项目选择性接受配置。可接受 `{ engineId, themeId, info, config, coverPrompt? }` 草稿或完整产品 JSON。合并后的配置会再次校验。

文字服务商预设包括 Agnes（中国站，默认 `agnes-3.0-flash`）、DeepSeek（默认 `deepseek-flash`）、小米 MiMo（默认 `mimo-v2.6-flash`）和自定义 Chat Completions。选服务商后会填好默认地址和模型，输入该服务商的 API Key 即可。小米 MiMo Token Plan 用户可在「接口地址」填控制台提供的兼容 OpenAI 地址。[Agnes 文字模型文档](https://wiki.agnes-ai.cn/zh-Hans/docs/agnes-30-flash) · [DeepSeek 首次调用](https://api-docs.deepseek.com/en/) · [小米 MiMo API 接入](https://mimo.mi.com/docs/zh-CN/quick-start/faq/api-integration)

文字模型可在创建页配置，图片模型可在封面区配置，两个入口也都可以在「设置」中找到。服务器已配置的模型显示「服务器已配置密钥」，保持可用直到管理员修改服务配置。静态工作台使用浏览器直连，手动填写的密钥仅保留在页面会话内。导出的产品不携带模型凭据。请求字段和生成流程通过模拟接口验证。

## 统一 HTML 导出及验证

同一个 Exporter 按 `engineId` 取出当前播放器、公共 CSS 和该引擎的适配样式，再将实际产品配置和位图资源一起内嵌。预览用沙箱 iframe 加载同一个导出结果。HTML 的 CSP 限定资源来源，交付文件在 `file://` 打开，三个引擎的分享卡片均可在浏览器生成 1080 × 1440 PNG。

自动化覆盖 V1 实际 IndexedDB 迁移、分值与题目编辑、三种引擎的 Chrome 和 Edge 离线交互与 PNG、剧情连线和条件分支、工具公式及分类、跨引擎主题、模板流程和 AI 配置校验。通过 PNG 签名与尺寸检查、预览和导出结果一致性检查，以及对运行期 HTTP 请求的监测验证输出。

## 当前限制

- 剧情引擎检查最多遍历 4096 个具体状态，复杂配置会报告覆盖限制。运行时最多前进 500 个节点。
- 测试引擎至多穷举 8192 种答案，超出时采样。工具使用边界样本探测依赖输入的公式错误，不能穷举连续输入。
- 可选 API 已通过模拟验证，真实接口的连通性和模型返回质量取决于所选提供方。
- 产品、主题、模板和运营记录按来源隔离。整库迁移保留内嵌资源和运营历史。

V1 示例封面仍使用内置 ImageGen 制作的月洞门素材 `src/data/demo/moon-gate.jpg`。同张素材可在示例中替换。生成提示词为 `cinematic archival photograph-inspired still life, dark timber moon gate, mountains and a river in dawn mist, persimmon-red sun, muted antique oxblood and copper, without text`。
