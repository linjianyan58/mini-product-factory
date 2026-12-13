import { describe, expect, it } from 'vitest'
import { partyToolboxProduct } from '../../../data/templates/party-toolbox'
import { werewolfProduct } from '../../../data/templates/party-werewolf'
import { party } from './index'
import { checkParty } from './check'
import { awardPoints, createPartyMatch, createSeededRng, currentPrompt, drawNextPrompt, eliminatePlayer, hideAndAdvanceDeal, nextRound, revealCurrentRole } from './run'
import { newParty, partySchema } from './schema'

describe('Party Game Engine 核心逻辑', () => {
  it('默认配置可通过 schema 与静态检查', () => {
    const config = partySchema.parse(newParty())
    const issues = checkParty({ info: { name: '茶局谁是卧底', subtitle: '', description: '', cover: '', opening: '', instructions: '', duration: '', resultNote: '', disclaimer: '', brand: '', price: '', originalPrice: '', audience: '', faq: '', showDisclaimer: true }, theme: {} as never, config })
    expect(issues.filter(i => i.level === 'error')).toEqual([])
  })

  it('角色分配、隐藏身份传递、随机抽题与淘汰胜负判断准确', () => {
    const config = newParty()
    let match = createPartyMatch(config, ['阿明', '小桃', '老周', '林夕'], createSeededRng(42))
    expect(match.players).toHaveLength(4)
    expect(match.players.filter(p => p.team === 'spy')).toHaveLength(1)
    expect(match.players.filter(p => p.team === 'civilian')).toHaveLength(3)

    // Pass-the-phone reveal & hide
    expect(match.revealed).toBe(false)
    match = revealCurrentRole(match)
    expect(match.revealed).toBe(true)
    match = hideAndAdvanceDeal(match)
    expect(match.revealed).toBe(false)
    expect(match.dealIndex).toBe(1)

    // Random prompt draw
    const first = currentPrompt(match)
    match = drawNextPrompt(config, match)
    expect(currentPrompt(match)?.id).not.toBe(first?.id)

    // Eliminate spy -> civilian wins immediately
    const spy = match.players.find(p => p.team === 'spy')!
    const afterElim = eliminatePlayer(config, match, spy.id)
    expect(afterElim.finished).toBe(true)
    expect(afterElim.outcome?.winner).toBe('civilian')
  })

  it('积分模式在回合结束后按最高分结算胜负', () => {
    const config = { ...newParty(), winMode: 'points' as const, rounds: 2 }
    let match = createPartyMatch(config, ['甲', '乙', '丙'], createSeededRng(7))
    match = awardPoints(match, match.players[1].id, 3)
    match = nextRound(config, match)
    expect(match.finished).toBe(false)
    match = nextRound(config, match)
    expect(match.finished).toBe(true)
    expect(match.outcome?.winner).toBe('points')
    expect(match.outcome?.winners[0].id).toBe(match.players[1].id)
  })

  it('4合1《聚会游戏百宝箱》满足题库数量、去重、词对随机分配与校验要求', () => {
    const toolboxProduct = partyToolboxProduct()
    const parsed = partySchema.parse(toolboxProduct.config)
    expect(checkParty(toolboxProduct)).toEqual([])
    expect(party.summary(parsed)).toContain('聚会百宝箱')
    expect(parsed.toolbox?.enabled).toBe(true)
    expect(parsed.toolbox?.games).toEqual(['truth-dare', 'undercover', 'tacit', 'lottery'])
    const truths = parsed.toolbox?.truths ?? []
    const dares = parsed.toolbox?.dares ?? []
    const pairs = parsed.toolbox?.undercoverPairs ?? []
    const tacits = parsed.toolbox?.tacitQuestions ?? []
    expect(truths.length + dares.length).toBeGreaterThanOrEqual(120)
    expect(new Set([...truths, ...dares]).size).toBe(truths.length + dares.length)
    expect(pairs.length).toBeGreaterThanOrEqual(60)
    expect(tacits.length).toBeGreaterThanOrEqual(60)

    const match = createPartyMatch(parsed, ['小橘', '阿木', '米糕', '丸子'], createSeededRng(101))
    const spy = match.players.find(p => p.team === 'spy')!
    const civ = match.players.find(p => p.team === 'civilian')!
    expect(spy.secretWord).not.toBe(civ.secretWord)
    expect(pairs.some(p => p.spy === spy.secretWord && p.civilian === civ.secretWord)).toBe(true)
  })

  it('《月夜狼人杀》通过校验无警告并保留夜晚技能分配', () => {
    const wwProduct = werewolfProduct()
    const parsed = partySchema.parse(wwProduct.config)
    expect(parsed.werewolf?.enabled).toBe(true)
    expect(checkParty(wwProduct)).toEqual([])
    expect(party.summary(parsed)).toContain('免法官狼人杀')

    const match = createPartyMatch(parsed, ['一号', '二号', '三号', '四号', '五号', '六号'], createSeededRng(202))
    expect(match.players).toHaveLength(6)
    expect(match.players.some(p => p.ability === 'wolf')).toBe(true)
    expect(match.players.some(p => p.ability === 'seer')).toBe(true)
    expect(match.players.some(p => p.ability === 'witch')).toBe(true)
    expect(match.players.some(p => p.ability === 'guard')).toBe(true)
  })
})
