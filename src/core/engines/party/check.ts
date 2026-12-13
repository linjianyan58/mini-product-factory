import type { Issue } from '../../validation'
import type { RuntimeProduct } from '../definition'
import type { PartyConfig } from './schema'

export function checkParty(project: RuntimeProduct<PartyConfig>): Issue[] {
  const { info, config } = project
  const issues: Issue[] = []
  if (!info.name.trim()) issues.push({ level: 'error', message: '请填写聚会游戏名称。', section: 'info', target: 'name' })
  if (config.minPlayers > config.maxPlayers) {
    issues.push({ level: 'error', message: '最少人数不能大于最多人数。', section: 'party-rules', target: 'minPlayers' })
  }
  if (config.roles.length === 0) {
    issues.push({ level: 'error', message: '请至少配置一个角色身份。', section: 'party-roles' })
  }
  const totalRoleCount = config.roles.reduce((sum, role) => sum + role.count, 0)
  if (totalRoleCount < config.minPlayers) {
    issues.push({ level: 'warning', message: `角色总人数（${totalRoleCount}）少于最少玩家数（${config.minPlayers}），超出部分会自动补齐平民。`, section: 'party-roles' })
  }
  for (const role of config.roles) {
    if (!role.name.trim()) issues.push({ level: 'error', message: '有角色缺少身份名称。', section: 'party-roles', target: role.id })
  }
  if (config.winMode === 'elimination') {
    const hasSpy = config.roles.some(r => r.team === 'spy')
    const hasCivilian = config.roles.some(r => r.team !== 'spy')
    if (!hasSpy || !hasCivilian) {
      issues.push({ level: 'error', message: '身份投票淘汰模式至少需要 1 个潜伏阵营角色和 1 个平民阵营角色。', section: 'party-roles' })
    }
  }
  if (config.prompts.length === 0) {
    issues.push({ level: 'error', message: '请至少添加 1 道随机题库卡片。', section: 'party-prompts' })
  } else {
    if (config.prompts.length < config.rounds && !config.werewolf?.enabled && !config.toolbox?.enabled) {
      issues.push({ level: 'warning', message: `题库数量（${config.prompts.length}）少于回合数（${config.rounds}），后期将循环抽题。`, section: 'party-prompts' })
    }
    for (const prompt of config.prompts) {
      if (!prompt.text.trim()) issues.push({ level: 'error', message: '有题库卡片缺少题目内容。', section: 'party-prompts', target: prompt.id })
    }
  }
  if (config.werewolf?.enabled) {
    const hasWolf = config.roles.some(role => role.ability === 'wolf')
    const hasGood = config.roles.some(role => (role.ability ?? 'none') !== 'wolf' && role.team !== 'spy')
    if (!hasWolf || !hasGood) {
      issues.push({ level: 'error', message: '免法官狼人杀模式至少需要配置 1 个狼人角色和 1 个好人阵营角色。', section: 'party-roles' })
    }
  }
  if (config.toolbox?.enabled) {
    if (config.toolbox.games.length === 0) {
      issues.push({ level: 'error', message: '4 合 1 百宝箱至少需要启用 1 个子游戏。', section: 'party-rules' })
    }
    if (config.toolbox.games.includes('truth-dare') && config.toolbox.truths.length + config.toolbox.dares.length === 0) {
      issues.push({ level: 'error', message: '真心话大冒险题库不能为空。', section: 'party-rules' })
    }
    if (config.toolbox.games.includes('undercover') && config.toolbox.undercoverPairs.length === 0) {
      issues.push({ level: 'error', message: '谁是卧底词对库不能为空。', section: 'party-rules' })
    }
    if (config.toolbox.games.includes('tacit') && config.toolbox.tacitQuestions.length === 0) {
      issues.push({ level: 'error', message: '默契挑战题库不能为空。', section: 'party-rules' })
    }
  }
  return issues
}
