import { z } from 'zod'

const str = z.string()
const id = str.min(1).refine(value => !Object.hasOwn(Object.prototype, value), 'ID 和保留字段冲突。')
const int = z.number().int()

export const partyTeams = ['civilian', 'spy', 'neutral'] as const
export type PartyTeam = (typeof partyTeams)[number]
export const partyTeamNames: Record<PartyTeam, string> = {
  civilian: '好人 / 平民阵营',
  spy: '卧底 / 潜伏阵营',
  neutral: '中立 / 特殊阵营',
}

export const partyWinModes = ['elimination', 'points'] as const
export type PartyWinMode = (typeof partyWinModes)[number]
export const partyWinModeNames: Record<PartyWinMode, string> = {
  elimination: '身份投票淘汰（阵营胜负）',
  points: '回合积分竞速（高分获胜）',
}

export const partyRoleAbilities = ['none', 'wolf', 'seer', 'witch', 'guard'] as const
export type PartyRoleAbility = (typeof partyRoleAbilities)[number]
export const partyRoleAbilityNames: Record<PartyRoleAbility, string> = {
  none: '无夜间技能（平民）',
  wolf: '狼人（夜晚共同袭击）',
  seer: '预言家（夜晚查验阵营）',
  witch: '女巫（解药救人 / 毒药毒杀）',
  guard: '守卫（每晚守护一人免刀）',
}

export const partyRoleSchema = z.object({
  id,
  name: str,
  team: z.enum(partyTeams),
  count: int.min(1).max(20),
  secretWord: str.default(''),
  hint: str.default(''),
  description: str.default(''),
  ability: z.enum(partyRoleAbilities).optional(),
})

export const partyPromptSchema = z.object({
  id,
  category: str.default(''),
  text: str,
  seconds: int.min(10).max(600).nullable().default(null),
})

export const partySubGames = ['truth-dare', 'undercover', 'tacit', 'lottery'] as const
export type PartySubGame = (typeof partySubGames)[number]

export const undercoverPairSchema = z.object({
  id,
  civilian: str.min(1),
  spy: str.min(1),
  hint: str.default(''),
})

export const tacitQuestionSchema = z.object({
  id,
  text: str.min(1),
  options: z.array(str.min(1)).min(2).max(4),
})

export const partyToolboxSchema = z.object({
  enabled: z.boolean().default(false),
  games: z.array(z.enum(partySubGames)).default(['truth-dare', 'undercover', 'tacit', 'lottery']),
  truths: z.array(str.min(1)).max(200).default([]),
  dares: z.array(str.min(1)).max(200).default([]),
  undercoverPairs: z.array(undercoverPairSchema).max(200).default([]),
  tacitQuestions: z.array(tacitQuestionSchema).max(200).default([]),
  lotteryItems: z.array(str.min(1)).max(120).default([]),
})

export const partySchema = z.object({
  minPlayers: int.min(2).max(16).default(3),
  maxPlayers: int.min(2).max(16).default(8),
  rounds: int.min(1).max(20).default(3),
  turnSeconds: int.min(10).max(600).default(60),
  winMode: z.enum(partyWinModes).default('elimination'),
  allowSkip: z.boolean().default(true),
  roles: z.array(partyRoleSchema).max(20),
  prompts: z.array(partyPromptSchema).max(300),
  outcomes: z.object({
    civilianWin: str.default('平民阵营成功找出所有潜伏者，守住了牌桌秩序！'),
    spyWin: str.default('潜伏者完美隐藏至终局，反客为主拿下本局胜利！'),
    pointsWin: str.default('多轮交锋结束，积分领先者摘得本场聚会 MVP！'),
    draw: str.default('局势难分高下，本局以平局收官，不如再来一局？'),
  }),
  toolbox: partyToolboxSchema.optional(),
  werewolf: z.object({
    enabled: z.boolean().default(false),
    nightSeconds: int.min(15).max(180).default(45),
    witchSelfHeal: z.boolean().default(true),
  }).optional(),
})

export type PartyConfig = z.infer<typeof partySchema>
export type PartyRole = z.infer<typeof partyRoleSchema>
export type PartyPrompt = z.infer<typeof partyPromptSchema>
export type UndercoverPair = z.infer<typeof undercoverPairSchema>
export type TacitQuestion = z.infer<typeof tacitQuestionSchema>
export type PartyToolbox = z.infer<typeof partyToolboxSchema>

export const partyKey = (prefix: string) => prefix + '_' + crypto.randomUUID().slice(0, 8)

export function newParty(): PartyConfig {
  return {
    minPlayers: 3,
    maxPlayers: 8,
    rounds: 3,
    turnSeconds: 60,
    winMode: 'elimination',
    allowSkip: true,
    roles: [
      { id: 'role_civilian', name: '茶客（平民）', team: 'civilian', count: 3, secretWord: '茉莉花茶', hint: '清香回甘，常见于午后茶席', description: '用简短线索描述你的密词，找出言辞最可疑的潜伏者。' },
      { id: 'role_spy', name: '卧底茶探', team: 'spy', count: 1, secretWord: '桂花乌龙', hint: '带花香的烘焙茶饮，别暴露细节', description: '伪装成普通茶客，混入讨论并撑到最后。' },
    ],
    prompts: [
      { id: 'p1', category: '线索描述', text: '每人用一句不超过 10 字的比喻形容你的密词，不能直接说出其中任意一字。', seconds: null },
      { id: 'p2', category: '情景联想', text: '如果你要在雨天点它，你会搭配什么点心或音乐？依次发言。', seconds: null },
      { id: 'p3', category: '终极质询', text: '自由向任意一位玩家追问一个是非题，随后投票淘汰最可疑的人。', seconds: 90 },
    ],
    outcomes: {
      civilianWin: '茶客阵营识破了所有潜伏者，守住了今日茶局！',
      spyWin: '卧底茶探成功隐藏身份至终局，悄然反杀！',
      pointsWin: '本轮聚会积分榜揭晓，最高分玩家获得全场 MVP！',
      draw: '回合结束仍难分胜负，本局握手言和！',
    },
  }
}
