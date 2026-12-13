import partyRuntime from '../../runtime/party.entry.generated.js?raw'
import partyStyles from '../../runtime/party.css?raw'
import { defineEngine } from '../definition'
import { checkParty } from './check'
import { newParty, partySchema } from './schema'

export const party = defineEngine({
  name: '聚会小游戏',
  description: '支持角色分配、隐藏身份传递、随机题库、倒计时回合与胜负判定。',
  version: 1,
  schema: partySchema,
  defaults: newParty,
  validate: checkParty,
  images: () => [],
  summary: config => {
    if (config.werewolf?.enabled) return `${config.minPlayers}–${config.maxPlayers} 人 · ${config.roles.length} 角色 · 免法官狼人杀`
    if (config.toolbox?.enabled) return `${config.minPlayers}–${config.maxPlayers} 人 · ${config.toolbox.games.length} 合 1 聚会百宝箱`
    return `${config.minPlayers}–${config.maxPlayers} 人 · ${config.roles.length} 身份 · ${config.prompts.length} 题卡`
  },
  runtime: partyRuntime,
  styles: partyStyles,
})
