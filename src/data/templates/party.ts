import { createProject } from '../../core/project'
import type { PartyConfig } from '../../core/engines/party/schema'
import { themePreset } from '../themes'

export function undercoverTeaPartyProduct() {
  const project = createProject('party', themePreset('tabletop'))
  const config: PartyConfig = {
    minPlayers: 3,
    maxPlayers: 8,
    rounds: 3,
    turnSeconds: 60,
    winMode: 'elimination',
    allowSkip: true,
    roles: [
      {
        id: 'role_guest',
        name: '寻常茶客',
        team: 'civilian',
        count: 3,
        secretWord: '茉莉花茶',
        hint: '淡雅花香、清透茶汤，常在午后轻饮',
        description: '轮流给出含蓄线索，既要证明自己拿的是真词，又不要让潜伏者猜透。',
      },
      {
        id: 'role_spy',
        name: '潜伏茶探',
        team: 'spy',
        count: 1,
        secretWord: '桂花乌龙',
        hint: '同样带花香，但茶汤更醇厚微焙',
        description: '仔细聆听众人描述，顺势伪装并诱导大家投错人，撑到终局即可翻盘。',
      },
      {
        id: 'role_host',
        name: '茶席见证人',
        team: 'civilian',
        count: 1,
        secretWord: '茉莉花茶',
        hint: '你同样属于茶客阵营，请留意每次发言前后的微小矛盾',
        description: '和茶客站在同一阵营，把握关键一票锁定卧底。',
      },
    ],
    prompts: [
      { id: 'p1', category: '第一印象', text: '每人用一句不超过 10 字的画面感短句形容你的密词，禁止直接说出密词中的任何字。', seconds: 60 },
      { id: 'p2', category: '场景联想', text: '如果要为它搭配一道点心和一段季节天气，你会怎么选？依次发言。', seconds: 60 },
      { id: 'p3', category: '一词快答', text: '用「颜色 / 温度 / 气味」三个维度里任选一个，给出 2–4 字关键词。', seconds: 45 },
      { id: 'p4', category: '焦点质询', text: '指定一位你最怀疑的玩家追问一个是非题，对方只能回答「是」或「不是」。', seconds: 75 },
      { id: 'p5', category: '终局陈词', text: '最后一次自证：说出你认为场上最可疑的人选及一条理由，随后投票。', seconds: 90 },
    ],
    outcomes: {
      civilianWin: '茶客阵营成功识破所有潜伏茶探，午后茶局大获全胜！',
      spyWin: '潜伏茶探瞒天过海撑到终局，悄然反客为主拿下本场胜利！',
      pointsWin: '多轮牌局结束，积分最高的玩家摘得本场聚会 MVP！',
      draw: '茶局波澜迭起，最终双方握手言和，再来一局分高下吧！',
    },
  }
  return {
    ...project,
    config,
    info: {
      ...project.info,
      name: '茶席谁是卧底',
      subtitle: '单机传阅发牌 · 随机话题卡 · 倒计时投票决胜',
      description: '3–8 人线下聚会即开即玩。每人秘密查看隐藏身份与密词，按回合抽题发言并投票揪出潜伏茶探。',
      opening: '把手机递给第一位玩家，发牌完毕后开启限时发言回合。',
      instructions: '支持自定义人数与昵称、防偷看传阅发牌、随机题库换题、倒计时与自动胜负结算。',
      duration: '约 10 分钟',
      resultNote: '可以保存本场战报图片发到聚会群留念。',
      disclaimer: '单文件离线运行，适合朋友聚会、破冰团建与桌面娱乐。',
      brand: '轻量桌游社',
    },
  }
}
