import { z } from 'zod'
import { parseModelJson } from '../core/json'
import type { Project } from '../core/project'
import { engineNames } from './ui'
import { recordId, type Marketing } from './model'
import { packageDraft, visualPlan } from './marketing-format'

export const angles = ['好奇心型','结果悬念型','场景代入型','互动邀请型','产品介绍型'] as const
const response = z.strictObject({ variants:z.array(z.strictObject({
  angle:z.enum(angles), title:z.string().trim().min(1).max(100), body:z.string().trim().min(1).max(5000),
  selling:z.string().trim().min(1).max(1500),
})).length(5) })
const kitResponse = response.extend({ packaging:packageDraft, visuals:visualPlan })
function engineFaqAnswer(project: Project): string[] {
  if (project.engineId === 'party') {
    return [
      'Q3：聚会游戏怎么和朋友一起玩？可以多人同屏或联机吗？',
      'A：支持线下同屏传阅或房主带局；若页面提供房间联机功能，房主创建房间号分享给好友即可加入。对局中请尽量保持当前标签页开启，不要随意刷新。',
    ]
  }
  if (project.engineId === 'story') {
    return [
      'Q3：互动剧情体验完一条路线后，可以重玩或解锁其他结局吗？',
      'A：可以。完成当前章节或结局后，可点击页面内的重新开始或回溯按钮再次体验不同分支选择。',
    ]
  }
  if (project.engineId === 'utility') {
    return [
      'Q3：工具填写的数据和生成结果会被上传或泄露吗？',
      'A：核心计算与结果生成均在您本地浏览器完成，输入内容默认不会上传到外部服务器，刷新或清除浏览器数据即可清空。',
    ]
  }
  return [
    'Q3：作答过程中能返回修改或重新测试吗？',
    'A：按页面引导逐步作答即可生成专属结果卡；支持按页面按钮重新测试，完成后可直接截图或保存结果页留念。',
  ]
}

export function defaultFaqFor(project: Project): string {
  const name = project.info.name.trim() || '本产品'
  const lines = [
    `Q1：购买《${name}》后会收到什么？怎么打开？`,
    'A：您会收到一个独立的 HTML 文件，无需安装 App 或注册账号。在手机或电脑浏览器中直接打开即可使用；微信/QQ 内建议点击右上角「在浏览器中打开」获得完整体验。',
    '',
    'Q2：支持哪些设备？需要一直联网吗？',
    'A：支持手机、平板和电脑主流浏览器（Chrome、Safari、Edge 等）。除联机玩法外核心功能可本地离线运行，记录仅保存在您当前设备的浏览器本地。',
    '',
    ...engineFaqAnswer(project),
    '',
    'Q4：偶尔点击没反应、没有声音或排版错乱怎么办？',
    'A：请确认已切换至系统自带浏览器或 Chrome/Safari 打开；首次点击页面可激活音效；如仍有异常可刷新页面或更换浏览器重试。',
    '',
    project.info.disclaimer.trim()
      ? `Q5：使用须知与免责说明\nA：${project.info.disclaimer.trim()}`
      : 'Q5：数字商品支持退换或二次转售吗？\nA：数字内容一经发货原则上不支持无理由退换；如遇文件无法打开请随时联系客服协助。个人购买仅供自用，请勿二次转售或公开分发。',
  ]
  return lines.join('\n')
}

export function emptyMarketing(project: Project): Marketing {
  return { ...recordId(), name:project.info.name, subtitle:project.info.subtitle, introduction:project.info.description,
    selling:'',instructions:project.info.instructions,scenarios:project.info.audience || '',notices:project.info.disclaimer,
    delivery:'下载 HTML 文件后，用浏览器打开即可体验。',faq:project.info.faq.trim() || defaultFaqFor(project),price:project.info.price || '',cover:'',preview:'',copy:[],assets:[] }
}

export function extractPriceNumber(raw = ''): string {
  const match = raw.trim().match(/(\d+(?:\.\d{1,2})?)/)
  if (!match) return ''
  const parsed = Number(match[1])
  return Number.isFinite(parsed) && parsed > 0 ? match[1] : ''
}

const priceTokenPattern =
  /([¥￥]\s*)(\d{1,4}(?:\.\d{1,2})?)|(?<![\d.vV%％])(\d{1,4}(?:\.\d{1,2})?)(\s*(?:元|块钱|RMB|rmb))(?![次式])|(?<![\d.vV])((?:0|[1-9]\d{0,2})\.\d{1,2})(?!\s*(?:%|％|倍|分钟|小时|秒|分|天|年|个|题|版|次|万|亿|kg|cm|px|MB|GB|KB|[\d.]))/g

export function unifyCopyPrices(variants: Marketing['copy'], configuredPrice = ''): Marketing['copy'] {
  const target = extractPriceNumber(configuredPrice)
  if (target) {
    const rewrite = (text: string) => text.replace(priceTokenPattern, (whole, g1?: string, g2?: string, g3?: string, g4?: string, g5?: string) => {
      const numeric = g2 ?? g3 ?? g5 ?? ''
      if (!numeric || !(Number(numeric) > 0)) return whole
      if (g1) return `${g1}${target}`
      if (g4) return `${target}${g4}`
      return target
    })
    return variants.map(entry => ({
      ...entry,
      title: rewrite(entry.title),
      body: rewrite(entry.body),
      selling: rewrite(entry.selling),
    }))
  }

  const normalized = new Set<string>()
  const rawTokens: string[] = []
  for (const entry of variants) {
    for (const field of [entry.title, entry.body, entry.selling]) {
      for (const match of field.matchAll(priceTokenPattern)) {
        const numeric = match[2] ?? match[3] ?? match[5] ?? ''
        const value = Number(numeric)
        if (numeric && Number.isFinite(value) && value > 0) {
          normalized.add(String(value))
          if (!rawTokens.includes(numeric)) rawTokens.push(numeric)
        }
      }
    }
  }
  if (normalized.size >= 2) {
    throw new Error(`未设置统一商品售价，但文案中混用了多个价格（${rawTokens.join('、')}）。请先填写「商品售价」，或重新生成不含虚构价格的文案。`)
  }
  return variants
}

function priceRuleForPrompt(price = ''): string {
  const target = extractPriceNumber(price)
  return target
    ? `【统一商品售价】本商品当前设定的售价为 ¥${target}。五版文案如提及价格，必须全部统一写为 ¥${target} 或 ${target} 元，严禁出现其他价格数字或自行编造原价/促销价。`
    : '【价格禁令】当前未设定商品售价，五版文案严禁自行编造任何具体售价金额（如 0.99、1.99、9.9 元等）。'
}

function marketingFacts(project: Project, packaging: Marketing) {
  const { name,subtitle,introduction,selling,instructions,scenarios,notices,delivery,faq,price } = packaging
  const normalizedPrice = extractPriceNumber(price)
  const facts = project.engineId === 'quiz' ? { questions:project.config.questions.length, results:project.config.results.map(item => item.name) }
    : project.engineId === 'story' ? { endings:project.config.nodes.filter(node => node.type === 'ending').map(node => node.name), choices:project.config.nodes.filter(node => node.type === 'choice').length }
    : project.engineId === 'party' ? { players:`${project.config.minPlayers}-${project.config.maxPlayers}`, roles:project.config.roles.map(item => item.name), prompts:project.config.prompts.length, rounds:project.config.rounds }
    : project.engineId === 'custom' ? { category:project.config.category, customHtml:true, audience:project.info.audience, duration:project.info.duration }
    : { inputs:project.config.fields.map(item => item.label), result:project.config.output.title, categories:project.config.output.categories.map(item => item.label) }
  return { engine:engineNames[project.engineId], productName:project.info.name, productDescription:project.info.description,
    productInstructions:project.info.instructions, disclaimer:project.info.disclaimer,
    ...(normalizedPrice ? { configuredPrice: `¥${normalizedPrice}` } : {}),
    existingPackaging:{ name,subtitle,introduction,selling,instructions,scenarios,notices,delivery,faq }, facts }
}
const jsonFormatRule = '6. JSON 格式要求：必须只输出一个合法 JSON 对象，严禁附带 Markdown 代码块或任何前后说明；键名与字符串定界符一律使用英文半角双引号 "，正文需要引号时请用「」替代，换行必须转义为 \\n。'
const copyRules = [
  '【小红书爆款写作规范】',
  '1. 标题（title，12–22 字）：必须带 1–2 个贴切 Emoji，使用情绪反差、具体场景痛点或悬念钩子（如「聚会冷场救星🔥」「测完真的惊呆了！」），高点击率、口语化、拒绝官话。',
  '2. 正文（body）：',
  '   - 黄金前两行：直接抛出共鸣痛点或真实使用瞬间，快速留人；',
  '   - 呼吸感排版：短句分段（每段不超过 2–3 行），用 ✨ / 👉 / 💡 / 📌 等 Emoji 列出玩法亮点、体验过程与真实结果形式；',
  '   - 突出真实省心卖点：如单文件离线打开、手机电脑通用、无需联网和下载 App；',
  '   - 评论区互动钩子：结尾抛一个容易接话的具体问题引导评论/收藏/分享；',
  '   - 话题标签：文末另起一行附 5–8 个精准小红书 #话题标签。',
  '3. 卖点金句（selling）：提炼 3–5 条可直接放在小红书首图或评论区置顶的短促卖点（用换行分隔，每条 ≤ 18 字）。',
  '4. 五种角度差异化：好奇心型（反常识/神秘感钩子）、结果悬念型（晒结果氛围/吊胃口）、场景代入型（周末/聚会/睡前/通勤真实画面）、互动邀请型（拉闺蜜/对象/朋友一起玩）、产品介绍型（干货拆解+直接安利）。',
  '5. 合规底线：必须依据产品真实事实写作，禁止虚构销量、好评率、夸大功效或科学结论，趣味测验仅作为娱乐体验；禁止添加未提供的价格、优惠、退换承诺和渠道政策。',
  jsonFormatRule,
].join('\n')
export function marketingPrompt(project: Project, packaging: Marketing) {
  return [
    '你是资深小红书爆款运营文案，请为这款数字商品撰写五种不同角度的小红书爆款笔记文案。仅返回符合 Schema 的 JSON 对象，每种 angle 各出现一次。',
    priceRuleForPrompt(packaging.price),
    copyRules,
    JSON.stringify(marketingFacts(project,packaging)).slice(0,20_000),
    JSON.stringify(z.toJSONSchema(response)),
  ].join('\n\n')
}
export function marketingKitPrompt(project: Project, packaging: Marketing, direction: string) {
  const { name,primary,secondary,background } = project.theme
  return [
    '你是资深小红书爆款操盘手，请为这款可用浏览器离线打开的互动数字商品，制作一套可直接发布的小红书完整营销套装。仅返回一个符合 JSON Schema 的对象。',
    'packaging 的每个字段都写入真实商品资料。faq 写 2–4 组买家最常问的真实操作问答。delivery 写清“下载单个 HTML 文件后，手机/电脑浏览器直接打开即可离线体验”。保留原产品名称，商品标题可补充真实卖点。',
    priceRuleForPrompt(packaging.price),
    'variants 给出五版小红书爆款文案，每种 angle 各一版。\n' + copyRules,
    'visuals 选择最契合产品调性的视觉模板，分别为 cover（封面首图）、selling（卖点对比图）、features（玩法预览图）、tutorial（使用教程图）、detail（详情长图）撰写高点击率中文展示标题、副标题和短句卖点；所有图片均直接用真实产品界面手机样机自动排版，无需再构思 AI 插画画面，prompt 仅用一句简洁中文概括该卡片主题即可。',
    '推广方向：' + (direction.trim().slice(0,400) || '按实际产品的体验和主题，为小红书制作高点击、高收藏的爆款图文素材。'),
    JSON.stringify({ theme:{name,primary,secondary,background}, ...marketingFacts(project,packaging) }).slice(0,20_000),
    JSON.stringify(z.toJSONSchema(kitResponse)),
  ].join('\n\n')
}
function decode(raw: string) {
  if (raw.length > 150_000) throw new Error('营销 JSON 超出大小限制。')
  return parseModelJson(raw, 150_000)
}
const dubious = /已售\s*[\d一二三四五六七八九十百千万]+|\d+\s*[%％]\s*好评|科学测出|保证.*(?:有效|准确)|真实用户.*好评/
function verifyClaims(values: string[]) {
  if (values.some(value => dubious.test(value))) throw new Error('文案含可疑销量、评价或效果承诺，请删除并根据真实商品改写。')
}
function validatedVariants(variants: z.infer<typeof response>['variants'], configuredPrice = ''): Marketing['copy'] {
  if (new Set(variants.map(variant => variant.angle)).size !== angles.length) throw new Error('每个文案方向需各出现一次。')
  verifyClaims(variants.map(entry => [entry.title,entry.body,entry.selling].join(' ')))
  const items = variants.map(variant => ({ ...variant,id:crypto.randomUUID() }))
  return unifyCopyPrices(items, configuredPrice)
}
export const parseMarketingCopy = (raw: string, configuredPrice = '') =>
  validatedVariants(response.parse(decode(raw)).variants, configuredPrice)
export function parseMarketingKit(raw: string, project: Project, current: Marketing): Marketing {
  const { packaging, variants, visuals } = kitResponse.parse(decode(raw))
  verifyClaims([...Object.values(packaging),...Object.values(visuals).flatMap(plan => typeof plan === 'string' ? [] : [plan.title,plan.subtitle,plan.body])])
  return { ...current,...packaging, price:current.price, copy:[...current.copy,...validatedVariants(variants, current.price)],
    aiKit:{ schemaVersion:1,projectUpdatedAt:project.updatedAt,visuals,completed:{} } }
}
export const copyAsText = (entry: Marketing['copy'][number]) =>
  [entry.title, entry.body, entry.selling ? `【卖点速记】\n${entry.selling}` : ''].filter(Boolean).join('\n\n')

export const allCopyAsText = (pack: Marketing) =>
  pack.copy.map((entry, idx) => `=== 第 ${idx + 1} 版 · ${entry.angle} ===\n\n${copyAsText(entry)}`).join('\n\n---\n\n')
