import { describe, expect, it } from 'vitest'
import { createAnyProject } from '../core/project'
import { personalityProduct } from '../data/templates/quiz'
import { packagePreview } from './delivery'
import { formatFileSize, inspectDataImage } from './graphics'
import { allCopyAsText, angles, defaultFaqFor, emptyMarketing, marketingPrompt, parseMarketingCopy } from './marketing'
import { buildMarketingBundle } from './marketing-bundle'
import { addKitAsset, buildLocalKitState, isAssetStale } from './marketing-kit'

const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lMcAAAAASUVORK5CYII='

it('uses one copy variant per angle and rejects invalid shape and conspicuous false proof claims', () => {
  const variants = angles.map(angle => ({ angle,title:'下班后做一次趣味小测试✨',body:'从选项走进不同结果，适合轻松分享。\n#趣味测试',selling:'离线打开即可体验。' }))
  const items = parseMarketingCopy(JSON.stringify({variants}))
  expect(items.map(item => item.angle)).toEqual(angles)
  expect(new Set(items.map(item => item.id)).size).toBe(5)
  expect(() => parseMarketingCopy(JSON.stringify({variants:variants.map(item => ({...item,angle:angles[0]}))}))).toThrow('各出现一次')
  expect(() => parseMarketingCopy(JSON.stringify({variants:[{...variants[0],title:'已售 2000'},...variants.slice(1)]}))).toThrow('可疑销量')
  const project = personalityProduct()
  const prompt = marketingPrompt(project,emptyMarketing(project))
  expect(prompt).toContain('娱乐体验')
  expect(prompt).toContain('小红书爆款')
  expect(prompt).toContain('#话题标签')
  expect(prompt).toContain('variants')
})

it('packs marketing copy, product info, and deduplicated images into one ZIP bundle', async () => {
  const project = personalityProduct()
  const pack = {
    ...emptyMarketing(project),
    selling: '单文件离线打开，手机电脑都能玩',
    cover: tinyPng,
    copy: angles.map((angle, i) => ({ id: `c${i}`, angle, title: `爆款标题${i + 1}🔥`, body: '正文内容 #小红书', selling: '卖点金句' })),
    assets: [
      { id: 'a1', name: '商品封面', data: tinyPng, createdAt: '2026-11-22T00:00:00.000Z' },
    ],
  }
  expect(allCopyAsText(pack)).toContain('爆款标题1🔥')
  const bundle = buildMarketingBundle(project, pack)
  expect(bundle.fileName).toMatch(/小红书营销素材包\.zip$/)
  expect(bundle.count).toBe(3) // 00-商品资料与FAQ.md + 01-小红书爆款文案 + 1 deduplicated PNG
  expect(bundle.imageCount).toBe(1)
  const buf = new Uint8Array(await bundle.blob.arrayBuffer())
  expect(buf[0]).toBe(0x50) // 'P'
  expect(buf[1]).toBe(0x4b) // 'K'
})

it('repairs Chinese quotes, unescaped newlines and code fences in 5 marketing variants JSON', () => {
  const dirty = `以下是为您生成的 5 版文案：
\`\`\`json
{
  “variants”：[
    ${angles.map((angle, i) => `{
      “angle”: “${angle}”,
      “title”: “聚会破冰"第${i + 1}弹"🔥”,
      “body”: “第一句共鸣\n第二句展开\n#互动测试”,
      “selling”: “离线即开即玩”
    }`).join(',\n')},
  ]
}
\`\`\``
  const parsed = parseMarketingCopy(dirty)
  expect(parsed).toHaveLength(5)
  expect(parsed[0].title).toBe('聚会破冰"第1弹"🔥')
  expect(parsed[0].body).toContain('\n')
})

describe('第三批营销与交付细节校验', () => {
  it('按商品售价统一 5 版文案价格，未填售价且混出多价格时拒绝载入', () => {
    const mixed = {
      variants: [
        { angle: angles[0], title: '限时 ¥1.99 测一测', body: '只要 0.99 元即可体验 12 道题，100% 离线打开，3 步上手。', selling: '仅需 2.99' },
        ...angles.slice(1).map(angle => ({
          angle, title: '分享这个趣味测验', body: '今日特惠 ¥9.9，离线随时玩。', selling: '超值体验',
        })),
      ],
    }
    const unified = parseMarketingCopy(JSON.stringify(mixed), '0.99')
    expect(unified[0].title).toBe('限时 ¥0.99 测一测')
    expect(unified[0].body).toBe('只要 0.99 元即可体验 12 道题，100% 离线打开，3 步上手。')
    expect(unified[0].selling).toBe('仅需 0.99')
    expect(unified[1].body).toContain('¥0.99')

    expect(() => parseMarketingCopy(JSON.stringify(mixed), '')).toThrow(/混用了多个价格/)

    const project = personalityProduct()
    expect(marketingPrompt(project, { ...emptyMarketing(project), price: '0.99' })).toContain('¥0.99')
    expect(marketingPrompt(project, emptyMarketing(project))).toContain('严禁自行编造')
  })

  it('识别内容修改后的过期宣传图，并解析 PNG 尺寸与卖家 ZIP 独立明细', () => {
    const project = { ...personalityProduct(), updatedAt: '2026-11-30T10:00:00.000Z' }
    expect(isAssetStale({ id: 'a1', name: '结果卡', data: tinyPng, createdAt: '2026-11-30T10:00:00.000Z', projectUpdatedAt: '2026-11-30T10:00:00.000Z' }, project)).toBe(false)
    expect(isAssetStale({ id: 'a1', name: '结果卡', data: tinyPng, createdAt: '2026-11-30T10:00:00.000Z', projectUpdatedAt: '2026-11-30T09:00:00.000Z' }, project)).toBe(true)

    const bytes = new Uint8Array(32)
    bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52], 0)
    const view = new DataView(bytes.buffer)
    view.setUint32(16, 1080)
    view.setUint32(20, 1440)
    const posterUrl = 'data:image/png;base64,' + btoa(String.fromCharCode(...bytes))
    const info = inspectDataImage(posterUrl)
    expect(info.width).toBe(1080)
    expect(info.height).toBe(1440)
    expect(info.ext).toBe('png')
    expect(formatFileSize(info.bytes)).toBe('32 B')

    const pack = {
      ...emptyMarketing(project),
      assets: [{ id: '1', name: '商品封面', data: tinyPng, createdAt: '2026-11-30T10:00:00.000Z' }],
    }
    const preview = packagePreview(project, pack)
    expect(preview.entries.some(e => e.path.startsWith('买家/') && e.label.includes('离线网页') && e.bytes > 0)).toBe(true)
    expect(preview.entries.some(e => e.path === '产品配置.json' && e.label === '产品可编辑配置源码')).toBe(true)
    expect(new Set(preview.entries.map(e => e.label)).size).toBe(preview.entries.length)
  })

  it('auto-generates engine-specific default FAQ and avoids 27B empty FAQ in package preview', () => {
    const quiz = personalityProduct()
    const party = createAnyProject('party')
    const story = createAnyProject('story')
    const utility = createAnyProject('utility')

    expect(defaultFaqFor(quiz)).toContain('重新测试')
    expect(defaultFaqFor(party)).toContain('聚会游戏')
    expect(defaultFaqFor(story)).toContain('解锁其他结局')
    expect(defaultFaqFor(utility)).toContain('本地浏览器完成')
    expect(emptyMarketing(quiz).faq).toContain(quiz.info.name)

    const emptyFaqPack = { ...emptyMarketing(quiz), faq: '' }
    const preview = packagePreview(quiz, emptyFaqPack)
    const faqEntry = preview.entries.find(e => e.path === '售后 FAQ.txt')
    expect(faqEntry).toBeTruthy()
    expect(faqEntry!.bytes).toBeGreaterThan(200)
    expect(preview.warnings.some(w => w.includes('自动生成默认售后 FAQ'))).toBe(true)
  })

  it('replaces old kit assets by slot name when completed map was cleared and preserves custom assets', () => {
    const project = personalityProduct()
    const kit = buildLocalKitState(project, emptyMarketing(project))
    const slotName = addKitAsset(emptyMarketing(project), kit, 'cover', tinyPng).assets[0].name
    const seededPack = {
      ...emptyMarketing(project),
      assets: [
        { id: 'old-1', name: slotName, data: tinyPng, createdAt: '2026-11-29T00:00:00.000Z', projectUpdatedAt: '2026-11-29T00:00:00.000Z' },
        { id: 'old-dup', name: slotName, data: tinyPng, createdAt: '2026-11-28T00:00:00.000Z' },
        { id: 'custom-keep', name: '我的自定义配图', data: tinyPng, createdAt: '2026-11-29T00:00:00.000Z' },
      ],
      aiKit: { ...kit, completed: {} },
    }

    const updated = addKitAsset(seededPack, seededPack.aiKit, 'cover', 'data:image/png;base64,FRESH')
    const slotAssets = updated.assets.filter(a => a.name === slotName)
    expect(slotAssets).toHaveLength(1)
    expect(slotAssets[0].data).toBe('data:image/png;base64,FRESH')
    expect(isAssetStale(slotAssets[0], project)).toBe(false)
    expect(updated.assets.some(a => a.id === 'custom-keep')).toBe(true)
    expect(updated.aiKit?.completed.cover).toBe(slotAssets[0].id)
  })
})
