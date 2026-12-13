import { z } from 'zod'

export const packagingFields = { name:'商品名称',subtitle:'商品副标题',introduction:'商品介绍',selling:'商品卖点',instructions:'使用说明',
  scenarios:'适用场景',notices:'注意事项',delivery:'交付说明',faq:'售后 FAQ' } as const

export const artworkSlots = {
  cover:'商品封面', selling:'商品卖点图', features:'产品功能展示图', tutorial:'使用教程图', detail:'商品详情长图',
} as const
export const kitSlots = { ...artworkSlots, process:'产品过程截图', result:'产品结果卡片' } as const
export type KitSlot = keyof typeof kitSlots
export type ArtworkSlot = keyof typeof artworkSlots
export const kitOrder: KitSlot[] = ['cover','selling','features','process','result','tutorial','detail']
export const isArtwork = (slot: KitSlot): slot is ArtworkSlot => Object.hasOwn(artworkSlots,slot)

export const templates = {
  magazine:'杂志编辑风', oriental:'东方复古风', minimal:'极简产品展示风', playful:'可爱插画风', game:'复古游戏风',
}
const template = z.enum(['magazine','oriental','minimal','playful','game'])
const brief = (max: number) => z.string().trim().min(1).max(max)
const poster = z.strictObject({ title:brief(42),subtitle:brief(72),body:brief(300),prompt:brief(1800) })
export const visualPlan = z.strictObject({
  template, cover:poster, selling:poster, features:poster, tutorial:poster, detail:poster,
})
export const kitStateSchema = z.object({
  schemaVersion:z.literal(1), projectUpdatedAt:z.iso.datetime(), visuals:visualPlan,
  completed:z.partialRecord(z.enum(['cover','selling','features','process','result','tutorial','detail']),z.string().min(1)),
})
export type KitState = z.infer<typeof kitStateSchema>
export const packageDraft = z.strictObject({
  name:brief(80),subtitle:brief(140),introduction:brief(1500),selling:brief(900),instructions:brief(900),
  scenarios:brief(600),notices:brief(700),delivery:brief(700),faq:brief(1300),
})
