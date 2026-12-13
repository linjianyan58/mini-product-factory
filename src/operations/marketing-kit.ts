import type { Project } from '../core/project'
import { visualStyleFor } from '../core/visual-styles'
import type { ApiSettings } from '../services/completion'
import { capturePlayer, captureResultCard, extractHighlights, renderArtwork, supportedArtwork, type ArtworkStep, type Screen, type Template } from './graphics'
import { isArtwork, kitOrder, kitSlots, type KitSlot, type KitState } from './marketing-format'
import { now, type Marketing } from './model'

export type ScreenCache = Map<string, string>

export function pendingKitSlots(pack: Marketing) {
  const assets = new Set(pack.assets.map(asset => asset.id))
  return pack.aiKit ? kitOrder.filter(slot => !assets.has(pack.aiKit!.completed[slot] ?? '')) : []
}

export function isAssetStale(asset: Marketing['assets'][number], project: Project): boolean {
  if (asset.projectUpdatedAt) return asset.projectUpdatedAt !== project.updatedAt
  const assetTime = Date.parse(asset.createdAt)
  const projectTime = Date.parse(project.updatedAt)
  if (!Number.isFinite(assetTime) || !Number.isFinite(projectTime)) return false
  return assetTime + 1000 < projectTime
}

function templateForTheme(project: Project): Template {
  const style = visualStyleFor(project.theme)
  if (style === 'editorial' || style === 'archive' || style === 'kinfolk') return 'magazine'
  if (style === 'botanical' || style === 'tarot' || style === 'codex') return 'oriental'
  if (style === 'dopamine' || style === 'illustrated') return 'playful'
  if (style === 'pixel' || style === 'cyber' || style === 'tabletop') return 'game'
  return 'minimal'
}

function clip(value: string, max: number, fallback: string) {
  const text = value.trim().slice(0, max)
  return text || fallback
}

function engineBadge(project: Project) {
  if (project.engineId === 'quiz') return '趣味互动测评'
  if (project.engineId === 'story') return '互动分支剧情'
  if (project.engineId === 'party') return '聚会联机桌游'
  if (project.engineId === 'custom') return '定制互动作品'
  return '轻量实用工具'
}

function engineChips(project: Project): string[] {
  if (project.engineId === 'quiz') {
    const dims = project.config.dimensions.length
    return [
      `${project.config.questions.length} 道精选题目`,
      dims > 1 ? `${dims} 个分析维度` : `${project.config.results.length} 种专属结果`,
      '生成专属结果图',
    ]
  }
  if (project.engineId === 'story') {
    const endings = project.config.nodes.filter(node => node.type === 'ending').length
    return ['多分支沉浸剧情', `${endings} 个可解锁结局`, '自动生成结局卡']
  }
  if (project.engineId === 'party') {
    return [`${project.config.minPlayers}-${project.config.maxPlayers} 人聚会`, '扫码跨网联机', '无需下载 App']
  }
  if (project.engineId === 'custom') {
    return [
      project.info.audience.trim() || '手机电脑通用',
      project.info.duration.trim() || '即开即玩',
      '单文件离线运行',
    ]
  }
  return ['参数实时测算', '可视化分析面板', '离线直接打开']
}

function tutorialSteps(project: Project): ArtworkStep[] {
  if (project.engineId === 'party') {
    return [
      { num: '01', title: '保存 HTML 单文件', desc: '获取独立 HTML 文件，房主在手机或电脑打开。' },
      { num: '02', title: '一键建房生成房间码', desc: '房主点击开始联机开房，生成二维码与 4 位房号。' },
      { num: '03', title: '好友扫码跨网加入', desc: '好友手机扫码即入房同步推进，免安装 App。' },
    ]
  }
  return [
    { num: '01', title: '保存收到的 HTML 文件', desc: '下单后获得单文件网页，手机或电脑本地保存。' },
    { num: '02', title: '浏览器直接点开体验', desc: '无需联网或下载安装软件，离线即可流畅打开。' },
    { num: '03', title: '保存专属分析结果卡', desc: '完成后自动生成专属报告，一键保存到手机相册。' },
  ]
}

function conciseChips(text: string, project: Project): string[] {
  const short = extractHighlights(text, 4).filter(item => item.length <= 16)
  return short.length >= 2 ? short.slice(0, 3) : engineChips(project)
}

export function buildLocalKitState(project: Project, pack: Marketing): KitState {
  const name = clip(pack.name || project.info.name, 42, '精品数字产品')
  const subtitle = clip(pack.subtitle || project.info.subtitle || project.info.description, 72, '手机电脑打开即玩 · 真实界面体验')
  const sellingBody = clip(pack.selling || pack.introduction || project.info.description || engineChips(project).join('\n'), 300, '真实互动界面\n单文件离线打开\n一键保存专属结果')
  const featureBody = clip(pack.introduction || project.info.description || sellingBody, 300, '真实界面直接演示核心玩法与交互体验。')
  const tutorialBody = clip(pack.instructions || pack.delivery || project.info.instructions, 300, '保存单个 HTML 文件后用浏览器直接打开即可体验。')
  const detailBody = clip([pack.selling, pack.scenarios, pack.introduction, ...engineChips(project)].filter(Boolean).join('\n'), 300, sellingBody)
  const prompt = clip(`${name} 真实界面排版素材`, 1800, '真实产品界面排版素材')

  return {
    schemaVersion: 1,
    projectUpdatedAt: project.updatedAt,
    visuals: {
      template: templateForTheme(project),
      cover: { title: name, subtitle, body: sellingBody, prompt },
      selling: { title: clip(`${name} · 实拍体验`, 42, '真实互动与即时结果'), subtitle, body: sellingBody, prompt },
      features: { title: '玩法界面先睹为快', subtitle: clip(pack.scenarios || subtitle, 72, subtitle), body: featureBody, prompt },
      tutorial: { title: '三步打开即玩，免下载安装', subtitle: '单文件 HTML 网页，手机电脑通用', body: tutorialBody, prompt },
      detail: { title: name, subtitle, body: detailBody, prompt },
    },
    completed: {},
  }
}

export function imagePrompt(kit: KitState, slot: KitSlot) {
  if (!isArtwork(slot)) return ''
  return [
    kit.visuals[slot].prompt,
    '以下宣传图将直接基于真实产品界面截图自动排版，无需外部图片生成模型。',
  ].join('\n')
}

export async function generateKitAsset(
  project: Project,
  kit: KitState,
  slot: KitSlot,
  _model: ApiSettings,
  signal: AbortSignal,
  cache?: ScreenCache,
) {
  signal.throwIfAborted()

  const cached = async (key: string, loader: () => Promise<string>) => {
    const hit = cache?.get(key)
    if (hit) return hit
    const result = await loader()
    signal.throwIfAborted()
    cache?.set(key, result)
    return result
  }

  const captureSafe = async (screen: Screen, maxEdge?: number): Promise<string> => {
    const key = `${screen}:${maxEdge ?? 'full'}`
    return cached(key, async () => {
      try {
        return await capturePlayer(project, screen, maxEdge)
      } catch {
        const fallback: Screen = screen === 'content' || screen === 'result' ? 'choice' : 'reset'
        try {
          return await capturePlayer(project, fallback, maxEdge)
        } catch {
          return await capturePlayer(project, 'reset', maxEdge)
        }
      }
    })
  }

  const captureResultBest = async (): Promise<string> => cached('resultCardOrResult', async () => {
    try {
      return await captureResultCard(project)
    } catch {
      return await captureSafe('result', 1800)
    }
  })

  if (slot === 'process') {
    return captureSafe('choice')
  }

  if (slot === 'result') {
    try {
      return await cached('resultCard', () => captureResultCard(project))
    } catch {
      const resultShot = await captureSafe('result', 1800)
      const plan = kit.visuals.selling
      return renderArtwork({
        ...supportedArtwork(project.theme, plan.title, plan.subtitle, plan.body),
        template: kit.visuals.template,
        size: 'portrait',
        variant: 'poster',
        badge: '真实结果页面',
        image: resultShot,
        chips: conciseChips(plan.body, project),
      })
    }
  }

  const plan = kit.visuals[slot]
  const base = {
    ...supportedArtwork(project.theme, plan.title, plan.subtitle, plan.body),
    template: kit.visuals.template,
  }

  if (slot === 'cover') {
    const homeShot = await captureSafe('reset', 1800)
    return renderArtwork({
      ...base,
      size: 'portrait',
      variant: 'poster',
      badge: engineBadge(project),
      image: homeShot,
      chips: engineChips(project),
    })
  }

  if (slot === 'selling') {
    const [choiceShot, resultShot] = await Promise.all([
      captureSafe('choice', 1800),
      captureSafe('result', 1800),
    ])
    return renderArtwork({
      ...base,
      size: 'portrait',
      variant: 'dual',
      badge: '实拍过程与结果',
      image: choiceShot,
      secondaryImage: resultShot,
      chips: conciseChips(plan.body, project),
      captions: ['真实交互过程', '即时生成结果'],
    })
  }

  if (slot === 'features') {
    const featureShot = await captureSafe(project.engineId === 'utility' ? 'choice' : 'content', 1800)
    return renderArtwork({
      ...base,
      size: 'portrait',
      variant: 'poster',
      badge: '核心体验实拍',
      image: featureShot,
    })
  }

  if (slot === 'tutorial') {
    const startShot = await captureSafe('reset', 1800)
    return renderArtwork({
      ...base,
      size: 'portrait',
      variant: 'tutorial',
      badge: '三步快速开玩',
      image: startShot,
      steps: tutorialSteps(project),
    })
  }

  // detail (1080x2400)
  const [homeShot, choiceShot, resultPreview] = await Promise.all([
    captureSafe('reset', 1800),
    captureSafe('choice', 1800),
    captureResultBest(),
  ])
  return renderArtwork({
    ...base,
    size: 'detail',
    variant: 'detail',
    badge: `${engineBadge(project)} · 真实界面全览`,
    image: homeShot,
    secondaryImage: choiceShot,
    tertiaryImage: resultPreview,
    chips: engineChips(project),
    steps: tutorialSteps(project),
    captions: ['真实打开首页', '真实体验过程'],
  })
}

export function addKitAsset(
  pack: Marketing,
  kit: KitState,
  slot: KitSlot,
  data: string,
  previousOverrideId?: string,
): Marketing {
  const slotName = kitSlots[slot]
  const previousId = pack.aiKit?.completed[slot] ?? kit.completed[slot] ?? previousOverrideId
  const previousAsset =
    (previousId ? pack.assets.find(asset => asset.id === previousId) : undefined) ??
    pack.assets.find(asset => asset.name === slotName)
  const replaceId = previousAsset?.id
  const id = crypto.randomUUID()
  const nextEntry = { id, name: slotName, data, createdAt: now(), projectUpdatedAt: kit.projectUpdatedAt }
  const nextAssets = replaceId
    ? pack.assets
        .map(asset => (asset.id === replaceId ? nextEntry : asset))
        .filter(asset => asset.id === id || asset.name !== slotName)
    : [...pack.assets, nextEntry]
  const shouldReplaceCover = slot === 'cover' && (!pack.cover || Boolean(previousAsset && pack.cover === previousAsset.data))
  const shouldReplacePreview = slot === 'process' && (!pack.preview || Boolean(previousAsset && pack.preview === previousAsset.data))

  return {
    ...pack,
    cover: shouldReplaceCover ? data : pack.cover,
    preview: shouldReplacePreview ? data : pack.preview,
    assets: nextAssets,
    aiKit: { ...kit, completed: { ...kit.completed, [slot]: id } },
  }
}
