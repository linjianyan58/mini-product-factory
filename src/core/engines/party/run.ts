import type { PartyConfig, PartyPrompt, PartyRole, PartyRoleAbility, PartyTeam, UndercoverPair } from './schema'

export type PartyPlayer = {
  id: string
  name: string
  roleId: string
  roleName: string
  team: PartyTeam
  ability?: PartyRoleAbility
  secretWord: string
  hint: string
  description: string
  alive: boolean
  score: number
}

export type PartyWinner = 'civilian' | 'spy' | 'points' | 'draw'

export type PartyOutcome = {
  winner: PartyWinner
  headline: string
  summary: string
  winners: PartyPlayer[]
}

export type PartyMatch = {
  players: PartyPlayer[]
  dealIndex: number
  revealed: boolean
  round: number
  maxRounds: number
  promptDeck: PartyPrompt[]
  promptCursor: number
  secondsLeft: number
  finished: boolean
  outcome?: PartyOutcome
  history: string[]
}

export function createSeededRng(seed: number): () => number {
  let state = (seed >>> 0) || 1
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function shuffle<T>(items: readonly T[], rng: () => number): T[] {
  const copy = [...items]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

function buildRolePool(roles: PartyRole[], playerCount: number): PartyRole[] {
  if (roles.length === 0) return []
  const pool: PartyRole[] = []
  for (const role of roles) {
    for (let i = 0; i < role.count; i++) pool.push(role)
  }
  const fallback = roles.find(r => r.team === 'civilian') ?? roles[0]
  while (pool.length < playerCount) pool.push(fallback)
  if (pool.length > playerCount) {
    // Keep at least one spy when available in elimination games
    const spies = pool.filter(r => r.team === 'spy')
    const others = pool.filter(r => r.team !== 'spy')
    if (spies.length > 0 && others.length > 0) {
      const keepSpies = Math.max(1, Math.min(spies.length, Math.floor(playerCount / 3)))
      return [...spies.slice(0, keepSpies), ...others.slice(0, playerCount - keepSpies)]
    }
    return pool.slice(0, playerCount)
  }
  return pool
}

export function createPartyMatch(
  config: PartyConfig,
  names: string[],
  rng: () => number = Math.random,
  wordPair?: UndercoverPair,
): PartyMatch {
  const count = Math.max(config.minPlayers, Math.min(config.maxPlayers, names.length || config.minPlayers))
  const cleanNames = Array.from({ length: count }, (_, i) => (names[i] ?? '').trim() || `玩家 ${i + 1}`)
  const activePair = wordPair ?? (config.toolbox?.undercoverPairs.length
    ? config.toolbox.undercoverPairs[Math.floor(rng() * config.toolbox.undercoverPairs.length)]
    : undefined)
  const assignedRoles = shuffle(buildRolePool(config.roles, count), rng)
  const players: PartyPlayer[] = cleanNames.map((name, i) => {
    const role = assignedRoles[i] ?? { id: 'default', name: '参与者', team: 'civilian' as const, count: 1, secretWord: '', hint: '', description: '' }
    const secretWord = activePair
      ? (role.team === 'spy' ? activePair.spy : activePair.civilian)
      : role.secretWord
    const hint = activePair?.hint || role.hint
    return {
      id: `player_${i + 1}`,
      name,
      roleId: role.id,
      roleName: role.name || '未命名身份',
      team: role.team,
      ability: role.ability ?? 'none',
      secretWord,
      hint,
      description: role.description,
      alive: true,
      score: 0,
    }
  })
  const promptDeck = shuffle(config.prompts, rng)
  const firstPrompt = promptDeck[0]
  return {
    players,
    dealIndex: 0,
    revealed: false,
    round: 1,
    maxRounds: config.rounds,
    promptDeck,
    promptCursor: 0,
    secondsLeft: firstPrompt?.seconds ?? config.turnSeconds,
    finished: false,
    history: [],
  }
}

export function currentPrompt(match: PartyMatch): PartyPrompt | undefined {
  if (match.promptDeck.length === 0) return undefined
  return match.promptDeck[match.promptCursor % match.promptDeck.length]
}

export function revealCurrentRole(match: PartyMatch): PartyMatch {
  return { ...match, revealed: true }
}

export function hideAndAdvanceDeal(match: PartyMatch): PartyMatch {
  return { ...match, revealed: false, dealIndex: match.dealIndex + 1 }
}

export function drawNextPrompt(config: PartyConfig, match: PartyMatch): PartyMatch {
  if (match.promptDeck.length <= 1) return match
  const promptCursor = (match.promptCursor + 1) % match.promptDeck.length
  const next = match.promptDeck[promptCursor]
  return { ...match, promptCursor, secondsLeft: next?.seconds ?? config.turnSeconds }
}

export function evaluateOutcome(config: PartyConfig, match: PartyMatch, forceEnd = false): PartyOutcome | undefined {
  if (config.winMode === 'elimination') {
    const alive = match.players.filter(p => p.alive)
    const aliveSpies = alive.filter(p => p.team === 'spy')
    const aliveCivilians = alive.filter(p => p.team !== 'spy')
    const hadSpy = match.players.some(p => p.team === 'spy')
    if (hadSpy && aliveSpies.length === 0) {
      return {
        winner: 'civilian',
        headline: '平民阵营获胜',
        summary: config.outcomes.civilianWin,
        winners: match.players.filter(p => p.team !== 'spy'),
      }
    }
    if (hadSpy && aliveSpies.length >= aliveCivilians.length) {
      return {
        winner: 'spy',
        headline: '潜伏阵营获胜',
        summary: config.outcomes.spyWin,
        winners: match.players.filter(p => p.team === 'spy'),
      }
    }
    if (forceEnd || match.round > match.maxRounds) {
      if (hadSpy && aliveSpies.length > 0) {
        return {
          winner: 'spy',
          headline: '潜伏阵营撑到终局',
          summary: config.outcomes.spyWin,
          winners: match.players.filter(p => p.team === 'spy'),
        }
      }
      return {
        winner: 'draw',
        headline: '平局收官',
        summary: config.outcomes.draw,
        winners: alive,
      }
    }
    return undefined
  }

  // points mode
  if (!forceEnd && match.round <= match.maxRounds) return undefined
  const topScore = Math.max(0, ...match.players.map(p => p.score))
  const leaders = match.players.filter(p => p.score === topScore)
  if (leaders.length === match.players.length && topScore === 0) {
    return { winner: 'draw', headline: '平局收官', summary: config.outcomes.draw, winners: leaders }
  }
  if (leaders.length > 1) {
    return {
      winner: 'draw',
      headline: `并列第一（${topScore} 分）`,
      summary: config.outcomes.draw,
      winners: leaders,
    }
  }
  return {
    winner: 'points',
    headline: `${leaders[0].name} 获胜（${topScore} 分）`,
    summary: config.outcomes.pointsWin,
    winners: leaders,
  }
}

export function eliminatePlayer(config: PartyConfig, match: PartyMatch, playerId: string): PartyMatch {
  const target = match.players.find(p => p.id === playerId)
  if (!target || !target.alive || match.finished) return match
  const players = match.players.map(p => p.id === playerId ? { ...p, alive: false } : p)
  const history = [...match.history, `第 ${match.round} 回合：${target.name} 被投出（${target.roleName}）`]
  const updated: PartyMatch = { ...match, players, history }
  const immediate = evaluateOutcome(config, updated, false)
  if (immediate) return { ...updated, finished: true, outcome: immediate }
  return nextRound(config, updated)
}

export function awardPoints(match: PartyMatch, playerId: string, delta: number): PartyMatch {
  if (match.finished) return match
  const players = match.players.map(p => p.id === playerId ? { ...p, score: Math.max(0, p.score + delta) } : p)
  return { ...match, players }
}

export function nextRound(config: PartyConfig, match: PartyMatch): PartyMatch {
  if (match.finished) return match
  const round = match.round + 1
  const promptCursor = match.promptDeck.length > 0 ? (match.promptCursor + 1) % match.promptDeck.length : 0
  const nextPrompt = match.promptDeck[promptCursor]
  const stepped: PartyMatch = {
    ...match,
    round,
    promptCursor,
    secondsLeft: nextPrompt?.seconds ?? config.turnSeconds,
  }
  const outcome = evaluateOutcome(config, stepped, round > match.maxRounds)
  if (outcome) return { ...stepped, round: Math.min(round, match.maxRounds), finished: true, outcome }
  return stepped
}

export function settleMatch(config: PartyConfig, match: PartyMatch): PartyMatch {
  const outcome = evaluateOutcome(config, match, true) ?? {
    winner: 'draw' as const,
    headline: '平局收官',
    summary: config.outcomes.draw,
    winners: match.players,
  }
  return { ...match, finished: true, outcome }
}
