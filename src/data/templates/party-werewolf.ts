import { createProject } from '../../core/project'
import type { PartyConfig } from '../../core/engines/party/schema'
import { themePreset } from '../themes'

export function werewolfProduct() {
  const project = createProject('party', themePreset('tarot'))
  const config: PartyConfig = {
    minPlayers: 4,
    maxPlayers: 12,
    rounds: 8,
    turnSeconds: 90,
    winMode: 'elimination',
    allowSkip: true,
    werewolf: {
      enabled: true,
      nightSeconds: 45,
      witchSelfHeal: true,
    },
    roles: [
      {
        id: 'role_wolf',
        name: '月夜狼人',
        team: 'spy',
        count: 2,
        ability: 'wolf',
        secretWord: '狼人阵营',
        hint: '夜晚可与狼队友商议袭击一名玩家',
        description: '白天隐藏身份融入讨论，夜晚与同伴共同决定袭击目标，淘汰所有好人或让狼人人数不少于好人即获胜。',
      },
      {
        id: 'role_seer',
        name: '预言家',
        team: 'civilian',
        count: 1,
        ability: 'seer',
        secretWord: '神职 · 查验',
        hint: '每晚可查验一名玩家的阵营身份（仅自己可见）',
        description: '每夜查验一名存疑玩家，白天用逻辑与查验信息带领好人放逐狼人。',
      },
      {
        id: 'role_witch',
        name: '女巫',
        team: 'civilian',
        count: 1,
        ability: 'witch',
        secretWord: '神职 · 双药',
        hint: '拥有一瓶解药（可救今夜被刀者）和一瓶毒药，全场各限用 1 次',
        description: '夜晚可得知谁被狼人袭击并决定是否救援，也可以对可疑目标使用毒药。',
      },
      {
        id: 'role_guard',
        name: '守卫',
        team: 'civilian',
        count: 1,
        ability: 'guard',
        secretWord: '神职 · 守护',
        hint: '每晚可守护一名玩家免受狼刀（不可连续两晚守同一人）',
        description: '在黑夜悄然守护关键神职或自己，挡下狼人袭击制造平安夜。',
      },
      {
        id: 'role_villager',
        name: '镇民',
        team: 'civilian',
        count: 3,
        ability: 'none',
        secretWord: '平民阵营',
        hint: '没有夜晚技能，依靠白天发言逻辑和投票放逐狼人',
        description: '仔细聆听众人发言细节与票型变化，用关键一票把狼人投出局。',
      },
    ],
    prompts: [
      { id: 'ww_d1', category: '天亮自由发言', text: '根据昨夜平安夜或出局信息依次发言，预言家与好人可在此轮交换线索并判断归票方向。', seconds: 90 },
      { id: 'ww_d2', category: '焦点对峙', text: '请发言最受怀疑的两位玩家分别陈词自证，其余玩家记录逻辑破绽并准备投票放逐。', seconds: 90 },
      { id: 'ww_d3', category: '决胜归票', text: '结合历史票型与查验线索锁定最终放逐目标，全员在手机端完成匿名投票。', seconds: 75 },
    ],
    outcomes: {
      civilianWin: '黎明降临！好人阵营识破并放逐了全部狼人，月夜小镇重归安宁！',
      spyWin: '夜幕彻底笼罩小镇，狼人阵营人数已压制好人，潜伏者赢得终局胜利！',
      pointsWin: '本场夜幕对局结算完成，逻辑之星脱颖而出！',
      draw: '黎明与黑夜势均力敌，本场对局以平局收官。',
    },
  }
  return {
    ...project,
    config,
    info: {
      ...project.info,
      name: '月夜狼人杀（免法官联机）',
      subtitle: '扫码进房自动主持 · 天黑闭眼全自动 · 狼人/预言家/女巫/守卫',
      description: '无需专门留一个人当法官！房主打开即开房，好友扫码用自己手机看身份、夜晚释放狼刀/查验/双药/守护技能，天亮自动播报结果并开启白天投票。',
      opening: '点击「创建联机房间」生成二维码，好友扫码进房后即可开启免法官全自动狼人杀。',
      instructions: '4–12 人局自动平衡角色比例；亦保留单机发牌模式供线下有法官时使用。',
      duration: '约 15 分钟',
      resultNote: '对局结束后可保存复盘战报或返回大厅再来一局。',
      disclaimer: '支持联网跨设备实时联机与线下单机发牌兜底。',
      brand: '轻量桌游社',
    },
  }
}
