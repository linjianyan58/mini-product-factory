import { randomInt, randomUUID } from 'node:crypto'
import { readRequest, sendJson } from './model-gateway.mjs'

const maxRooms = 500
const maxPlayers = 16
const roomTtlMs = 2 * 3600_000
const rateWindowMs = 10 * 60_000
const rateCreateMax = 20
const maxBodyBytes = 256 * 1024

function str(value, max = 200) {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

function shuffle(items) {
  const copy = [...items]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = randomInt(0, i + 1)
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

function requestOrigin(req) {
  const proto = req.headers['x-forwarded-proto']?.toString().split(',')[0].trim() || 'http'
  const host = req.headers.host || '127.0.0.1'
  return `${proto}://${host}`
}

function setCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
}

function sanitizeConfig(raw) {
  const cfg = raw && typeof raw === 'object' ? raw : {}
  const minPlayers = Math.max(2, Math.min(16, Number(cfg.minPlayers) || 3))
  const maxAllowed = Math.max(minPlayers, Math.min(16, Number(cfg.maxPlayers) || 8))
  const rounds = Math.max(1, Math.min(20, Number(cfg.rounds) || 3))
  const turnSeconds = Math.max(10, Math.min(600, Number(cfg.turnSeconds) || 60))
  const winMode = cfg.winMode === 'points' ? 'points' : 'elimination'
  const roles = Array.isArray(cfg.roles) ? cfg.roles.slice(0, 20).map(r => ({
    id: str(r?.id, 60) || randomUUID().slice(0, 8),
    name: str(r?.name, 40) || '参与者',
    team: r?.team === 'spy' || r?.team === 'neutral' ? r.team : 'civilian',
    count: Math.max(1, Math.min(20, Number(r?.count) || 1)),
    secretWord: str(r?.secretWord, 80),
    hint: str(r?.hint, 160),
    description: str(r?.description, 240),
    ability: ['none', 'wolf', 'seer', 'witch', 'guard'].includes(r?.ability) ? r.ability : undefined,
  })) : []
  const prompts = Array.isArray(cfg.prompts) ? cfg.prompts.slice(0, 300).map(p => ({
    id: str(p?.id, 60) || randomUUID().slice(0, 8),
    category: str(p?.category, 40),
    text: str(p?.text, 300),
    seconds: p?.seconds === null || p?.seconds === undefined ? null : Math.max(10, Math.min(600, Number(p.seconds) || turnSeconds)),
  })) : []
  const outcomesRaw = cfg.outcomes && typeof cfg.outcomes === 'object' ? cfg.outcomes : {}
  const outcomes = {
    civilianWin: str(outcomesRaw.civilianWin, 240) || '平民阵营成功找出所有潜伏者！',
    spyWin: str(outcomesRaw.spyWin, 240) || '潜伏阵营撑到终局，拿下本局胜利！',
    pointsWin: str(outcomesRaw.pointsWin, 240) || '积分最高者摘得本场聚会 MVP！',
    draw: str(outcomesRaw.draw, 240) || '局势难分高下，本局平局收官！',
  }
  const tb = cfg.toolbox && typeof cfg.toolbox === 'object' && cfg.toolbox.enabled ? {
    enabled: true,
    games: Array.isArray(cfg.toolbox.games) && cfg.toolbox.games.length
      ? cfg.toolbox.games.filter(g => ['truth-dare', 'undercover', 'tacit', 'lottery'].includes(g))
      : ['truth-dare', 'undercover', 'tacit', 'lottery'],
    truths: Array.isArray(cfg.toolbox.truths) ? cfg.toolbox.truths.map(s => str(s, 200)).filter(Boolean).slice(0, 200) : [],
    dares: Array.isArray(cfg.toolbox.dares) ? cfg.toolbox.dares.map(s => str(s, 200)).filter(Boolean).slice(0, 200) : [],
    undercoverPairs: Array.isArray(cfg.toolbox.undercoverPairs)
      ? cfg.toolbox.undercoverPairs.slice(0, 200).map(p => ({
        id: str(p?.id, 60) || randomUUID().slice(0, 8),
        civilian: str(p?.civilian, 60),
        spy: str(p?.spy, 60),
        hint: str(p?.hint, 120),
      })).filter(p => p.civilian && p.spy)
      : [],
    tacitQuestions: Array.isArray(cfg.toolbox.tacitQuestions)
      ? cfg.toolbox.tacitQuestions.slice(0, 200).map(q => ({
        id: str(q?.id, 60) || randomUUID().slice(0, 8),
        text: str(q?.text, 200),
        options: Array.isArray(q?.options) ? q.options.map(o => str(o, 80)).filter(Boolean).slice(0, 4) : [],
      })).filter(q => q.text && q.options.length >= 2)
      : [],
    lotteryItems: Array.isArray(cfg.toolbox.lotteryItems) ? cfg.toolbox.lotteryItems.map(s => str(s, 120)).filter(Boolean).slice(0, 120) : [],
  } : undefined

  const ww = cfg.werewolf && typeof cfg.werewolf === 'object' && cfg.werewolf.enabled ? {
    enabled: true,
    nightSeconds: Math.max(15, Math.min(180, Number(cfg.werewolf.nightSeconds) || 45)),
    witchSelfHeal: cfg.werewolf.witchSelfHeal !== false,
  } : undefined

  return { minPlayers, maxPlayers: maxAllowed, rounds, turnSeconds, winMode, roles, prompts, outcomes, toolbox: tb, werewolf: ww }
}

function buildRolePool(roles, count) {
  if (!roles.length) {
    return Array.from({ length: count }, (_, i) => ({
      id: i === 0 ? 'spy' : 'civ',
      name: i === 0 ? '潜伏者' : '平民',
      team: i === 0 ? 'spy' : 'civilian',
      secretWord: '',
      hint: '',
      description: '',
    }))
  }
  const pool = []
  for (const role of roles) {
    for (let i = 0; i < role.count; i++) pool.push(role)
  }
  const fallback = roles.find(r => r.team === 'civilian') ?? roles[0]
  while (pool.length < count) pool.push(fallback)
  if (pool.length > count) {
    const spies = pool.filter(r => r.team === 'spy')
    const others = pool.filter(r => r.team !== 'spy')
    if (spies.length > 0 && others.length > 0) {
      const keepSpies = Math.max(1, Math.min(spies.length, Math.floor(count / 3)))
      return [...spies.slice(0, keepSpies), ...others.slice(0, count - keepSpies)]
    }
    return pool.slice(0, count)
  }
  return pool
}

function evaluateUndercoverOutcome(room, forceEnd = false) {
  const { config, game } = room
  const players = room.players
  if (config.winMode === 'elimination') {
    const alive = players.filter(p => p.alive)
    const aliveSpies = alive.filter(p => p.secret?.team === 'spy')
    const aliveCivs = alive.filter(p => p.secret?.team !== 'spy')
    const hadSpy = players.some(p => p.secret?.team === 'spy')
    if (hadSpy && aliveSpies.length === 0) {
      return { winner: 'civilian', headline: '平民阵营获胜', summary: config.outcomes.civilianWin }
    }
    if (hadSpy && aliveSpies.length >= aliveCivs.length) {
      return { winner: 'spy', headline: '潜伏阵营获胜', summary: config.outcomes.spyWin }
    }
    if (forceEnd || game.round > game.maxRounds) {
      if (hadSpy && aliveSpies.length > 0) {
        return { winner: 'spy', headline: '潜伏阵营撑到终局', summary: config.outcomes.spyWin }
      }
      return { winner: 'draw', headline: '平局收官', summary: config.outcomes.draw }
    }
    return null
  }
  if (!forceEnd && game.round <= game.maxRounds) return null
  const top = Math.max(0, ...players.map(p => p.score))
  const leaders = players.filter(p => p.score === top)
  if (leaders.length > 1 || top === 0) {
    return { winner: 'draw', headline: leaders.length > 1 && top > 0 ? `并列第一（${top} 分）` : '平局收官', summary: config.outcomes.draw }
  }
  return { winner: 'points', headline: `${leaders[0].name} 获胜（${top} 分）`, summary: config.outcomes.pointsWin }
}

function projectViewFor(room, viewerId) {
  const me = room.players.find(p => p.id === viewerId)
  const revealedAll = room.phase === 'result'
  const g = room.game
  const players = room.players.map(p => ({
    id: p.id,
    name: p.name,
    isHost: p.id === room.hostId,
    alive: p.alive,
    score: p.score,
    ...(revealedAll || !p.alive ? { roleName: p.secret?.roleName ?? '', team: p.secret?.team, secretWord: p.secret?.secretWord ?? '' } : {}),
  }))

  let gameView = null
  if (g) {
    if (g.kind === 'undercover') {
      const prompt = g.promptDeck.length ? g.promptDeck[g.promptCursor % g.promptDeck.length] : null
      gameView = {
        kind: 'undercover',
        round: g.round,
        maxRounds: g.maxRounds,
        prompt,
        deadline: g.deadline,
        voting: g.voting ? {
          votedIds: Object.keys(g.voting.votes),
          myVote: g.voting.votes[viewerId] || '',
          totalAlive: room.players.filter(p => p.alive).length,
        } : null,
        lastVoteResult: g.lastVoteResult || null,
        history: g.history,
        outcome: g.outcome || null,
      }
    } else if (g.kind === 'truth-dare') {
      gameView = {
        kind: 'truth-dare',
        round: g.round,
        mode: g.mode,
        targetId: g.targetId,
        targetName: room.players.find(p => p.id === g.targetId)?.name || '',
        prompt: g.prompt,
        history: g.history,
      }
    } else if (g.kind === 'tacit') {
      const q = g.questions[g.cursor % g.questions.length]
      const counts = q.options.map((_, idx) => Object.values(g.answers).filter(v => v === idx).length)
      gameView = {
        kind: 'tacit',
        round: g.round,
        question: q,
        submittedIds: Object.keys(g.answers),
        myAnswer: Object.hasOwn(g.answers, viewerId) ? g.answers[viewerId] : null,
        revealed: g.revealed,
        counts: g.revealed ? counts : null,
        winners: g.winners || [],
        history: g.history,
      }
    } else if (g.kind === 'lottery') {
      gameView = {
        kind: 'lottery',
        drawn: g.drawn,
        history: g.history,
      }
    } else if (g.kind === 'werewolf') {
      const prompt = g.promptDeck.length ? g.promptDeck[g.promptCursor % g.promptDeck.length] : null
      const myAbility = me?.secret?.ability || 'none'
      const wolfMates = myAbility === 'wolf'
        ? room.players.filter(p => p.secret?.ability === 'wolf').map(p => ({
          id: p.id,
          name: p.name,
          alive: p.alive,
          voteTargetId: g.wolfVotes[p.id] || '',
        }))
        : []
      const aliveActors = room.players.filter(p => p.alive && ['wolf', 'seer', 'guard'].includes(p.secret?.ability || 'none'))
      const doneActors = aliveActors.filter(p => {
        const ab = p.secret?.ability
        if (ab === 'wolf') return Boolean(g.wolfVotes[p.id])
        if (ab === 'seer') return g.seerDone
        if (ab === 'guard') return g.guardDone
        return false
      })
      const victimPlayer = g.nightVictimId ? room.players.find(p => p.id === g.nightVictimId) : null
      gameView = {
        kind: 'werewolf',
        day: g.day,
        subPhase: g.subPhase,
        nightStep: g.nightStep,
        deadline: g.deadline,
        dawnMessage: g.dawnMessage,
        prompt,
        actorProgress: { done: doneActors.length, total: aliveActors.length },
        myNightDone: myAbility === 'wolf' ? Boolean(g.wolfVotes[viewerId])
          : myAbility === 'seer' ? g.seerDone
          : myAbility === 'guard' ? g.guardDone
          : myAbility === 'witch' ? g.witchActionDone
          : true,
        wolfMates,
        seerLogs: myAbility === 'seer' ? (me?.seerLogs ?? []) : [],
        guardLastId: myAbility === 'guard' ? (g.lastGuardedId || '') : '',
        witchState: myAbility === 'witch' ? {
          healLeft: g.witchHealLeft,
          poisonLeft: g.witchPoisonLeft,
          selfHealAllowed: Boolean(room.config.werewolf?.witchSelfHeal),
          victimId: g.nightStep === 'witch' ? (g.nightVictimId || '') : '',
          victimName: g.nightStep === 'witch' ? (victimPlayer?.name || '') : '',
          done: g.witchActionDone,
        } : null,
        voting: g.voting ? {
          votedIds: Object.keys(g.voting.votes),
          myVote: g.voting.votes[viewerId] || '',
          totalAlive: room.players.filter(p => p.alive).length,
        } : null,
        lastVoteResult: g.lastVoteResult || null,
        judgeLogs: g.judgeLogs ?? [],
        history: g.history,
        outcome: g.outcome || null,
      }
    } else if (g.kind === 'custom') {
      gameView = {
        kind: 'custom',
        state: g.state,
        messages: g.messages,
        version: g.version,
      }
    }
  }

  return {
    code: room.code,
    title: room.title,
    subtitle: room.subtitle,
    productId: room.productId,
    joinUrl: room.joinUrl,
    phase: room.phase,
    isToolbox: Boolean(room.config.toolbox?.enabled),
    isWerewolf: Boolean(room.config.werewolf?.enabled),
    games: room.config.toolbox?.games ?? (room.config.werewolf?.enabled ? ['werewolf'] : ['undercover']),
    minPlayers: room.config.minPlayers,
    maxPlayers: room.config.maxPlayers,
    me: me ? {
      id: me.id,
      name: me.name,
      isHost: me.id === room.hostId,
      alive: me.alive,
      score: me.score,
      secret: me.secret || null,
    } : null,
    players,
    game: gameView,
    updatedAt: room.updatedAt,
  }
}

export function createPartyRooms() {
  const rooms = new Map()
  const createHits = new Map()

  const cleaner = setInterval(() => {
    const now = Date.now()
    for (const [code, room] of rooms) {
      if (now - room.updatedAt > roomTtlMs) {
        for (const stream of room.streams.values()) {
          try { stream.end() } catch {}
        }
        rooms.delete(code)
      }
    }
  }, 60_000)
  cleaner.unref?.()

  function allowCreate(req) {
    const ip = req.headers['x-forwarded-for']?.toString().split(',')[0].trim() || req.socket?.remoteAddress || 'local'
    const now = Date.now()
    const bucket = createHits.get(ip)
    if (!bucket || now - bucket.start > rateWindowMs) {
      createHits.set(ip, { start: now, count: 1 })
      if (createHits.size > 4000) {
        for (const [k, v] of createHits) if (now - v.start > rateWindowMs) createHits.delete(k)
      }
      return true
    }
    if (bucket.count >= rateCreateMax) return false
    bucket.count += 1
    return true
  }

  function nextCode() {
    for (let i = 0; i < 40; i++) {
      const code = String(randomInt(1000, 10000))
      if (!rooms.has(code)) return code
    }
    throw new Error('房间繁忙，请重试。')
  }

  function broadcast(room) {
    room.updatedAt = Date.now()
    for (const [playerId, res] of room.streams) {
      if (res.destroyed || res.writableEnded) {
        room.streams.delete(playerId)
        continue
      }
      try {
        res.write(`data: ${JSON.stringify(projectViewFor(room, playerId))}\n\n`)
      } catch {
        room.streams.delete(playerId)
      }
    }
  }

  function startUndercover(room) {
    const { config } = room
    const count = room.players.length
    const pairs = config.toolbox?.undercoverPairs ?? []
    const activePair = pairs.length ? pairs[randomInt(0, pairs.length)] : null
    const pool = shuffle(buildRolePool(config.roles, count))
    room.players.forEach((player, i) => {
      const role = pool[i]
      player.alive = true
      player.secret = {
        roleName: role.name || '参与者',
        team: role.team,
        secretWord: activePair ? (role.team === 'spy' ? activePair.spy : activePair.civilian) : role.secretWord,
        hint: activePair?.hint || role.hint,
        description: role.description,
      }
    })
    const promptDeck = config.prompts.length
      ? shuffle(config.prompts)
      : [{ id: 'default', category: '自由发言', text: '每人用一句话含蓄描述你的密词，然后开始投票找出潜伏者。', seconds: config.turnSeconds }]
    const firstSeconds = promptDeck[0]?.seconds ?? config.turnSeconds
    room.phase = 'playing'
    room.game = {
      kind: 'undercover',
      round: 1,
      maxRounds: config.rounds,
      promptDeck,
      promptCursor: 0,
      deadline: Date.now() + firstSeconds * 1000,
      voting: null,
      lastVoteResult: null,
      scored: false,
      history: [],
      outcome: null,
    }
  }

  function resolveVote(room) {
    const g = room.game
    if (!g || g.kind !== 'undercover' || !g.voting) return
    const aliveIds = new Set(room.players.filter(p => p.alive).map(p => p.id))
    const tally = new Map()
    for (const targetId of Object.values(g.voting.votes)) {
      if (aliveIds.has(targetId)) tally.set(targetId, (tally.get(targetId) ?? 0) + 1)
    }
    let topVotes = 0
    let topIds = []
    for (const [id, count] of tally) {
      if (count > topVotes) { topVotes = count; topIds = [id] }
      else if (count === topVotes) topIds.push(id)
    }

    if (topIds.length !== 1 || topVotes === 0) {
      g.lastVoteResult = { eliminatedId: null, eliminatedName: '', text: '本轮投票平票，无人出局，进入下一回合。' }
      g.history.push(`第 ${g.round} 回合：平票，无人出局`)
      g.voting = null
      g.round += 1
    } else {
      const target = room.players.find(p => p.id === topIds[0])
      target.alive = false
      const msg = `第 ${g.round} 回合：${target.name}（${target.secret?.roleName || '玩家'}）被投出`
      g.lastVoteResult = { eliminatedId: target.id, eliminatedName: target.name, text: msg }
      g.history.push(msg)
      g.voting = null
      const immediate = evaluateUndercoverOutcome(room, false)
      if (immediate) {
        g.outcome = awardTeamOutcome(room, immediate)
        room.phase = 'result'
        return
      }
      g.round += 1
    }

    const after = evaluateUndercoverOutcome(room, false)
    if (after) {
      g.round = Math.min(g.round, g.maxRounds)
      g.outcome = awardTeamOutcome(room, after)
      room.phase = 'result'
      return
    }
    g.promptCursor = (g.promptCursor + 1) % g.promptDeck.length
    const sec = g.promptDeck[g.promptCursor]?.seconds ?? room.config.turnSeconds
    g.deadline = Date.now() + sec * 1000
  }

  function buildWerewolfPool(roles, count) {
    const wolves = roles.filter(r => r.ability === 'wolf' || r.team === 'spy')
    const seer = roles.find(r => r.ability === 'seer')
    const witch = roles.find(r => r.ability === 'witch')
    const guard = roles.find(r => r.ability === 'guard')
    const villager = roles.find(r => r.ability === 'none' || (!r.ability && r.team === 'civilian')) ?? {
      id: 'villager', name: '镇民', team: 'civilian', ability: 'none', secretWord: '平民阵营', hint: '白天推理投票', description: '用投票投出狼人。',
    }
    const wolfBase = wolves[0] ?? {
      id: 'wolf', name: '狼人', team: 'spy', ability: 'wolf', secretWord: '狼人阵营', hint: '夜晚刀人', description: '消灭所有好人获胜。',
    }
    const wolfCount = count >= 9 ? 3 : count >= 6 ? 2 : 1
    const pool = []
    for (let i = 0; i < wolfCount; i++) pool.push(wolfBase)
    if (seer && pool.length < count) pool.push(seer)
    if (witch && pool.length < count) pool.push(witch)
    if (guard && count >= 5 && pool.length < count) pool.push(guard)
    while (pool.length < count) pool.push(villager)
    return pool.slice(0, count)
  }

  function awardTeamOutcome(room, outcome) {
    if (!room.game || room.game.scored) return outcome
    room.game.scored = true
    if (outcome?.winner !== 'civilian' && outcome?.winner !== 'spy') {
      return { ...outcome, winnerIds: [], scoreDelta: 0 }
    }
    const isWerewolf = room.game.kind === 'werewolf'
    const winnerIds = []
    for (const p of room.players) {
      if (!p.secret) continue
      const isSpy = isWerewolf
        ? (p.secret.ability === 'wolf' || p.secret.team === 'spy')
        : p.secret.team === 'spy'
      if (outcome.winner === 'spy' ? isSpy : !isSpy) {
        p.score += 1
        winnerIds.push(p.id)
      }
    }
    return { ...outcome, winnerIds, scoreDelta: winnerIds.length > 0 ? 1 : 0 }
  }

  function evaluateWerewolfOutcome(room) {
    const { config } = room
    const alive = room.players.filter(p => p.alive)
    const aliveWolves = alive.filter(p => p.secret?.ability === 'wolf' || p.secret?.team === 'spy')
    const aliveGoods = alive.filter(p => p.secret?.ability !== 'wolf' && p.secret?.team !== 'spy')
    if (aliveWolves.length === 0) {
      return { winner: 'civilian', headline: '好人阵营获胜', summary: config.outcomes.civilianWin }
    }
    if (aliveWolves.length >= aliveGoods.length) {
      return { winner: 'spy', headline: '狼人阵营获胜', summary: config.outcomes.spyWin }
    }
    return null
  }

  function pushJudgeLog(g, { day, kind, title, text, detail = '' }) {
    if (!Array.isArray(g.judgeLogs)) g.judgeLogs = []
    g.judgeLogs.push({
      id: randomUUID().slice(0, 8),
      day,
      kind,
      title,
      text,
      detail,
    })
  }

  function startWerewolf(room) {
    const { config } = room
    const pool = shuffle(buildWerewolfPool(config.roles, room.players.length))
    room.players.forEach((player, i) => {
      const role = pool[i]
      player.alive = true
      player.seerLogs = []
      player.secret = {
        roleName: role.name || '镇民',
        team: role.team,
        ability: role.ability || (role.team === 'spy' ? 'wolf' : 'none'),
        secretWord: role.secretWord || role.name,
        hint: role.hint || '',
        description: role.description || '',
      }
    })
    const promptDeck = config.prompts.length
      ? config.prompts
      : [{ id: 'ww_default', category: '白天讨论', text: '根据昨夜消息依次发言并投票放逐狼人。', seconds: config.turnSeconds }]
    const nightSeconds = config.werewolf?.nightSeconds ?? 45
    room.phase = 'playing'
    room.game = {
      kind: 'werewolf',
      day: 1,
      subPhase: 'night',
      nightStep: 'action',
      deadline: Date.now() + nightSeconds * 1000,
      wolfVotes: {},
      seerDone: false,
      guardDone: false,
      guardTargetId: '',
      lastGuardedId: '',
      witchHealLeft: true,
      witchPoisonLeft: true,
      witchHealed: false,
      witchPoisonTargetId: '',
      witchActionDone: false,
      nightVictimId: '',
      dawnMessage: '',
      promptDeck,
      promptCursor: 0,
      voting: null,
      lastVoteResult: null,
      scored: false,
      judgeLogs: [],
      history: [],
      outcome: null,
    }
    pushJudgeLog(room.game, {
      day: 1,
      kind: 'night',
      title: '第 1 夜 · 天黑请闭眼',
      text: '夜幕降临，请狼人、预言家、守卫与女巫依次在手机上完成行动。',
    })
  }

  function pickWolfVictim(room) {
    const g = room.game
    const tally = new Map()
    for (const targetId of Object.values(g.wolfVotes)) {
      if (targetId) tally.set(targetId, (tally.get(targetId) ?? 0) + 1)
    }
    let bestId = ''
    let bestCount = 0
    for (const [id, count] of tally) {
      if (count > bestCount) { bestCount = count; bestId = id }
    }
    return bestId
  }

  function resolveWerewolfNight(room) {
    const g = room.game
    if (!g || g.kind !== 'werewolf') return
    const victimId = g.nightVictimId
    const guarded = victimId && victimId === g.guardTargetId
    const saved = victimId && g.witchHealed
    const diedIds = new Set()
    if (victimId) {
      if (guarded && saved) diedIds.add(victimId) // 同守同救奶穿规则
      else if (!guarded && !saved) diedIds.add(victimId)
    }
    if (g.witchPoisonTargetId) diedIds.add(g.witchPoisonTargetId)

    const deadNames = []
    for (const id of diedIds) {
      const p = room.players.find(entry => entry.id === id && entry.alive)
      if (p) {
        p.alive = false
        deadNames.push(p.name)
      }
    }

    g.lastGuardedId = g.guardTargetId || ''
    g.guardTargetId = ''
    g.nightVictimId = ''
    g.witchHealed = false
    g.witchPoisonTargetId = ''
    g.witchActionDone = false
    g.wolfVotes = {}
    g.seerDone = false
    g.guardDone = false

    if (deadNames.length === 0) {
      g.dawnMessage = `第 ${g.day} 天天亮了：昨晚是平安夜，无人倒下。`
      g.history.push(`第 ${g.day} 夜：平安夜`)
      pushJudgeLog(g, {
        day: g.day,
        kind: 'dawn',
        title: `第 ${g.day} 天 · 天亮播报`,
        text: '天亮了，昨晚是平安夜，无人倒下。请开始白天讨论。',
      })
    } else {
      g.dawnMessage = `第 ${g.day} 天天亮了：昨晚 ${deadNames.join('、')} 倒下了。`
      g.history.push(`第 ${g.day} 夜：${deadNames.join('、')} 出局`)
      pushJudgeLog(g, {
        day: g.day,
        kind: 'dawn',
        title: `第 ${g.day} 天 · 天亮播报`,
        text: `天亮了，昨晚 ${deadNames.join('、')} 倒下了。请开始白天讨论。`,
      })
    }

    const outcome = evaluateWerewolfOutcome(room)
    if (outcome) {
      const finalOutcome = awardTeamOutcome(room, outcome)
      pushJudgeLog(g, {
        day: g.day,
        kind: 'result',
        title: '对局结束',
        text: `${finalOutcome.headline}！${finalOutcome.summary}${finalOutcome.winnerIds.length ? '（胜方全员 +1 分）' : ''}`,
      })
      g.outcome = finalOutcome
      room.phase = 'result'
      return
    }
    g.subPhase = 'day'
    g.nightStep = 'action'
    g.voting = null
    g.lastVoteResult = null
    const promptSec = g.promptDeck[g.promptCursor % g.promptDeck.length]?.seconds ?? room.config.turnSeconds
    g.deadline = Date.now() + promptSec * 1000
  }

  function maybeAdvanceWerewolfNight(room) {
    const g = room.game
    if (!g || g.kind !== 'werewolf' || g.subPhase !== 'night') return
    if (g.nightStep === 'action') {
      const aliveWolves = room.players.filter(p => p.alive && p.secret?.ability === 'wolf')
      const aliveSeer = room.players.find(p => p.alive && p.secret?.ability === 'seer')
      const aliveGuard = room.players.find(p => p.alive && p.secret?.ability === 'guard')
      const wolvesDone = aliveWolves.every(w => Boolean(g.wolfVotes[w.id]))
      const seerDone = !aliveSeer || g.seerDone
      const guardDone = !aliveGuard || g.guardDone
      if (!wolvesDone || !seerDone || !guardDone) return

      g.nightVictimId = pickWolfVictim(room)
      const aliveWitch = room.players.find(p => p.alive && p.secret?.ability === 'witch')
      if (aliveWitch && (g.witchHealLeft || g.witchPoisonLeft)) {
        g.nightStep = 'witch'
        g.witchActionDone = false
        g.deadline = Date.now() + (room.config.werewolf?.nightSeconds ?? 45) * 1000
      } else {
        resolveWerewolfNight(room)
      }
      return
    }
    if (g.nightStep === 'witch' && g.witchActionDone) {
      resolveWerewolfNight(room)
    }
  }

  function resolveWerewolfDayVote(room) {
    const g = room.game
    if (!g || g.kind !== 'werewolf' || !g.voting) return
    const aliveIds = new Set(room.players.filter(p => p.alive).map(p => p.id))
    const tally = new Map()
    const votersByTarget = new Map()
    for (const [voterId, targetId] of Object.entries(g.voting.votes)) {
      if (!aliveIds.has(targetId)) continue
      tally.set(targetId, (tally.get(targetId) ?? 0) + 1)
      const voterName = room.players.find(p => p.id === voterId)?.name || '玩家'
      const voters = votersByTarget.get(targetId) ?? []
      voters.push(voterName)
      votersByTarget.set(targetId, voters)
    }
    const tallyEntries = [...tally.entries()].sort((a, b) => b[1] - a[1])
    const detail = tallyEntries.length
      ? `票型：${tallyEntries.map(([id, count]) => {
          const targetName = room.players.find(p => p.id === id)?.name || '未知'
          const voters = votersByTarget.get(id) ?? []
          return `${targetName} ${count} 票（${voters.join('、')}）`
        }).join('；')}`
      : '本轮无人投票'

    let topVotes = 0
    let topIds = []
    for (const [id, count] of tallyEntries) {
      if (count > topVotes) { topVotes = count; topIds = [id] }
      else if (count === topVotes) topIds.push(id)
    }

    if (topIds.length !== 1 || topVotes === 0) {
      g.lastVoteResult = { eliminatedId: null, eliminatedName: '', text: `第 ${g.day} 天放逐投票平票，无人出局，即将入夜。`, detail }
      g.history.push(`第 ${g.day} 天：平票无人出局（${detail}）`)
      pushJudgeLog(g, {
        day: g.day,
        kind: 'vote',
        title: `第 ${g.day} 天 · 放逐投票结果`,
        text: '本轮放逐投票平票，无人出局。',
        detail,
      })
    } else {
      const target = room.players.find(p => p.id === topIds[0])
      target.alive = false
      g.lastVoteResult = { eliminatedId: target.id, eliminatedName: target.name, text: `第 ${g.day} 天：${target.name}（${topVotes} 票）被投票放逐！`, detail }
      g.history.push(`第 ${g.day} 天：${target.name}（${target.secret?.roleName || '玩家'}）被放逐（${detail}）`)
      pushJudgeLog(g, {
        day: g.day,
        kind: 'vote',
        title: `第 ${g.day} 天 · 放逐投票结果`,
        text: `${target.name}（${topVotes} 票）被投票放逐出局！`,
        detail,
      })
    }
    g.voting = null
    const outcome = evaluateWerewolfOutcome(room)
    if (outcome) {
      const finalOutcome = awardTeamOutcome(room, outcome)
      pushJudgeLog(g, {
        day: g.day,
        kind: 'result',
        title: '对局结束',
        text: `${finalOutcome.headline}！${finalOutcome.summary}${finalOutcome.winnerIds.length ? '（胜方全员 +1 分）' : ''}`,
      })
      g.outcome = finalOutcome
      room.phase = 'result'
      return
    }
    g.day += 1
    g.subPhase = 'night'
    g.nightStep = 'action'
    g.promptCursor = (g.promptCursor + 1) % g.promptDeck.length
    g.deadline = Date.now() + (room.config.werewolf?.nightSeconds ?? 45) * 1000
    pushJudgeLog(g, {
      day: g.day,
      kind: 'night',
      title: `第 ${g.day} 夜 · 天黑请闭眼`,
      text: `夜幕降临，进入第 ${g.day} 夜，请夜晚角色继续行动。`,
    })
  }

  return {
    close() {
      clearInterval(cleaner)
      for (const room of rooms.values()) {
        for (const stream of room.streams.values()) {
          try { stream.end() } catch {}
        }
        room.streams.clear()
      }
      rooms.clear()
    },

    async handle(req, res, url) {
      setCors(res)
      if (req.method === 'OPTIONS') {
        res.writeHead(204)
        return res.end()
      }

      const pathname = url.pathname
      if (pathname === '/api/public/rooms' && req.method === 'POST') {
        if (!allowCreate(req)) return sendJson(res, 429, { error: '创建房间过于频繁，请稍后再试。' })
        if (rooms.size >= maxRooms) return sendJson(res, 503, { error: '当前在线房间较多，请稍后再试。' })
        let body
        try { body = await readRequest(req, maxBodyBytes) }
        catch { return sendJson(res, 400, { error: '建房请求数据无效。' }) }
        const hostName = str(body?.hostName, 20) || '房主'
        const code = nextCode()
        const hostId = randomUUID().slice(0, 12)
        const hostToken = randomUUID()
        const joinUrl = `${requestOrigin(req)}/room?code=${code}`
        const isCustom = body?.kind === 'custom' || body?.mode === 'custom'
        const initialCustomState = isCustom && body?.state && typeof body.state === 'object' ? body.state : {}
        const room = {
          code,
          hostId,
          title: str(body?.title, 80) || '聚会联机房间',
          subtitle: str(body?.subtitle, 160),
          productId: str(body?.productId, 120),
          joinUrl,
          config: sanitizeConfig(body?.config),
          phase: isCustom ? 'playing' : 'lobby',
          players: [{ id: hostId, name: hostName, token: hostToken, alive: true, score: 0, secret: null }],
          game: isCustom ? { kind: 'custom', state: initialCustomState, messages: [], version: 1 } : null,
          streams: new Map(),
          updatedAt: Date.now(),
        }
        rooms.set(code, room)
        return sendJson(res, 200, { code, playerId: hostId, token: hostToken, joinUrl, state: projectViewFor(room, hostId) })
      }

      const joinMatch = pathname.match(/^\/api\/public\/rooms\/(\d{4})\/join$/)
      if (joinMatch && req.method === 'POST') {
        const room = rooms.get(joinMatch[1])
        if (!room) return sendJson(res, 404, { error: '房间不存在或已过期。' })
        if (room.players.length >= room.config.maxPlayers || room.players.length >= maxPlayers) {
          return sendJson(res, 409, { error: '房间人数已满。' })
        }
        let body
        try { body = await readRequest(req, maxBodyBytes) }
        catch { return sendJson(res, 400, { error: '进房请求无效。' }) }
        const name = str(body?.name, 20)
        if (!name) return sendJson(res, 400, { error: '请先输入你的昵称。' })
        const playerId = randomUUID().slice(0, 12)
        const token = randomUUID()
        room.players.push({ id: playerId, name, token, alive: room.phase === 'lobby', score: 0, secret: null })
        broadcast(room)
        return sendJson(res, 200, { code: room.code, playerId, token, state: projectViewFor(room, playerId) })
      }

      const streamMatch = pathname.match(/^\/api\/public\/rooms\/(\d{4})\/(stream|state)$/)
      if (streamMatch && req.method === 'GET') {
        const room = rooms.get(streamMatch[1])
        if (!room) return sendJson(res, 404, { error: '房间不存在或已过期。' })
        const playerId = url.searchParams.get('playerId') || ''
        const token = url.searchParams.get('token') || ''
        const player = room.players.find(p => p.id === playerId && p.token === token)
        if (!player) return sendJson(res, 401, { error: '玩家凭证无效或已被移出房间。' })
        if (streamMatch[2] === 'state') {
          return sendJson(res, 200, projectViewFor(room, playerId))
        }
        const previous = room.streams.get(playerId)
        if (previous && !previous.destroyed) { try { previous.end() } catch {} }
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          'Connection': 'keep-alive',
          'X-Accel-Buffering': 'no',
        })
        room.streams.set(playerId, res)
        res.write(`data: ${JSON.stringify(projectViewFor(room, playerId))}\n\n`)
        const ping = setInterval(() => {
          if (res.destroyed || res.writableEnded) { clearInterval(ping); return }
          try { res.write(': ping\n\n') } catch { clearInterval(ping) }
        }, 25_000)
        ping.unref?.()
        req.on('close', () => {
          clearInterval(ping)
          if (room.streams.get(playerId) === res) room.streams.delete(playerId)
        })
        return
      }

      const actionMatch = pathname.match(/^\/api\/public\/rooms\/(\d{4})\/action$/)
      if (actionMatch && req.method === 'POST') {
        const room = rooms.get(actionMatch[1])
        if (!room) return sendJson(res, 404, { error: '房间不存在或已过期。' })
        let body
        try { body = await readRequest(req, maxBodyBytes) }
        catch { return sendJson(res, 400, { error: '操作数据无效。' }) }
        const playerId = str(body?.playerId, 40)
        const token = str(body?.token, 80)
        const player = room.players.find(p => p.id === playerId && p.token === token)
        if (!player) return sendJson(res, 401, { error: '玩家凭证无效。' })
        const isHost = playerId === room.hostId
        const type = str(body?.type, 40)

        const needHost = () => {
          if (!isHost) { sendJson(res, 403, { error: '只有房主可以执行该操作。' }); return false }
          return true
        }

        if (type === 'kick') {
          if (!needHost()) return
          const targetId = str(body?.targetId, 40)
          if (targetId && targetId !== room.hostId) {
            const kicked = room.streams.get(targetId)
            if (kicked && !kicked.destroyed) { try { kicked.end() } catch {} }
            room.streams.delete(targetId)
            room.players = room.players.filter(p => p.id !== targetId)
          }
        } else if (type === 'back-lobby') {
          if (!needHost()) return
          room.phase = 'lobby'
          room.game = null
          for (const p of room.players) { p.alive = true; p.secret = null }
        } else if (type === 'start-game') {
          if (!needHost()) return
          const gameType = str(body?.game, 40) || 'undercover'
          if (gameType === 'undercover') {
            if (room.players.length < 2) return sendJson(res, 400, { error: '至少需要 2 名玩家才能开局。' })
            startUndercover(room)
          } else if (gameType === 'truth-dare') {
            const mode = body?.mode === 'dare' ? 'dare' : 'truth'
            const deck = mode === 'dare' ? (room.config.toolbox?.dares ?? []) : (room.config.toolbox?.truths ?? [])
            const target = room.players[randomInt(0, room.players.length)]
            room.phase = 'playing'
            room.game = {
              kind: 'truth-dare',
              round: 1,
              mode,
              targetId: target.id,
              prompt: deck.length ? deck[randomInt(0, deck.length)] : '说说你最近最开心的一件小事！',
              history: [],
            }
          } else if (gameType === 'tacit') {
            const qs = room.config.toolbox?.tacitQuestions ?? []
            if (!qs.length) return sendJson(res, 400, { error: '未配置默契挑战题库。' })
            room.phase = 'playing'
            room.game = {
              kind: 'tacit',
              round: 1,
              questions: shuffle(qs),
              cursor: 0,
              answers: {},
              revealed: false,
              winners: [],
              history: [],
            }
          } else if (gameType === 'lottery') {
            room.phase = 'playing'
            room.game = { kind: 'lottery', drawn: '', history: [] }
          } else if (gameType === 'werewolf') {
            if (room.players.length < 3) return sendJson(res, 400, { error: '狼人杀至少需要 3 名玩家才能开局（建议 4–12 人）。' })
            startWerewolf(room)
          } else {
            return sendJson(res, 400, { error: '不支持的游戏模式。' })
          }
        } else if (room.game?.kind === 'werewolf') {
          const g = room.game
          const ability = player.secret?.ability || 'none'
          if (type === 'ww-night-action') {
            if (room.phase !== 'playing' || g.subPhase !== 'night' || g.nightStep !== 'action') {
              return sendJson(res, 400, { error: '当前不在夜晚行动阶段。' })
            }
            if (!player.alive) return sendJson(res, 403, { error: '已出局玩家无法行动。' })
            const action = str(body?.action, 20)
            const targetId = str(body?.targetId, 40)
            const target = room.players.find(p => p.id === targetId && p.alive)
            if (!target) return sendJson(res, 400, { error: '请选择一名存活玩家。' })

            if (action === 'kill') {
              if (ability !== 'wolf') return sendJson(res, 403, { error: '只有狼人可以执行袭击。' })
              g.wolfVotes[playerId] = targetId
            } else if (action === 'check') {
              if (ability !== 'seer') return sendJson(res, 403, { error: '只有预言家可以查验。' })
              if (g.seerDone) return sendJson(res, 400, { error: '本夜已查验过玩家。' })
              g.seerDone = true
              const isWolf = target.secret?.ability === 'wolf' || target.secret?.team === 'spy'
              player.seerLogs = [...(player.seerLogs ?? []), { day: g.day, targetName: target.name, isWolf }]
            } else if (action === 'guard') {
              if (ability !== 'guard') return sendJson(res, 403, { error: '只有守卫可以守护。' })
              if (g.guardDone) return sendJson(res, 400, { error: '本夜已使用过守护。' })
              if (g.lastGuardedId && g.lastGuardedId === targetId) {
                return sendJson(res, 400, { error: '守卫不能连续两晚守护同一名玩家。' })
              }
              g.guardDone = true
              g.guardTargetId = targetId
            } else {
              return sendJson(res, 400, { error: '不支持的夜晚技能操作。' })
            }
            maybeAdvanceWerewolfNight(room)
          } else if (type === 'ww-witch-action') {
            if (room.phase !== 'playing' || g.subPhase !== 'night' || g.nightStep !== 'witch') {
              return sendJson(res, 400, { error: '当前不在女巫回合。' })
            }
            if (!player.alive || ability !== 'witch') return sendJson(res, 403, { error: '只有存活的女巫可以操作药水。' })
            const choice = str(body?.choice, 20)
            if (choice === 'heal') {
              if (!g.witchHealLeft || !g.nightVictimId) return sendJson(res, 400, { error: '当前无法使用解药。' })
              if (g.nightVictimId === playerId && g.day > 1 && !room.config.werewolf?.witchSelfHeal) {
                return sendJson(res, 400, { error: '当前规则不允许女巫非首夜自救。' })
              }
              g.witchHealLeft = false
              g.witchHealed = true
            } else if (choice === 'poison') {
              if (!g.witchPoisonLeft) return sendJson(res, 400, { error: '毒药已用完。' })
              const targetId = str(body?.targetId, 40)
              const target = room.players.find(p => p.id === targetId && p.alive && p.id !== playerId)
              if (!target) return sendJson(res, 400, { error: '请选择一名其他存活玩家下毒。' })
              g.witchPoisonLeft = false
              g.witchPoisonTargetId = targetId
            } else if (choice !== 'pass') {
              return sendJson(res, 400, { error: '无效的女巫指令。' })
            }
            g.witchActionDone = true
            resolveWerewolfNight(room)
          } else if (type === 'ww-advance') {
            if (!needHost()) return
            if (g.subPhase === 'night') {
              if (g.nightStep === 'action') {
                g.nightVictimId = pickWolfVictim(room)
                const aliveWitch = room.players.find(p => p.alive && p.secret?.ability === 'witch')
                if (aliveWitch && (g.witchHealLeft || g.witchPoisonLeft)) {
                  g.nightStep = 'witch'
                  g.witchActionDone = false
                } else {
                  resolveWerewolfNight(room)
                }
              } else {
                resolveWerewolfNight(room)
              }
            }
          } else if (type === 'start-vote') {
            if (!needHost()) return
            if (room.phase !== 'playing' || g.subPhase !== 'day') return sendJson(res, 400, { error: '请在白天阶段开启放逐投票。' })
            g.voting = { votes: {} }
            g.lastVoteResult = null
            pushJudgeLog(g, {
              day: g.day,
              kind: 'vote',
              title: `第 ${g.day} 天 · 开启放逐投票`,
              text: '白天发言结束，请所有存活玩家投票选出要放逐的玩家。',
            })
          } else if (type === 'vote') {
            if (!player.alive) return sendJson(res, 403, { error: '已出局玩家不能投票。' })
            if (!g.voting) return sendJson(res, 400, { error: '当前尚未开启放逐投票。' })
            const targetId = str(body?.targetId, 40)
            const target = room.players.find(p => p.id === targetId && p.alive)
            if (!target) return sendJson(res, 400, { error: '投票对象无效。' })
            g.voting.votes[playerId] = targetId
            const aliveCount = room.players.filter(p => p.alive).length
            if (Object.keys(g.voting.votes).length >= aliveCount) {
              resolveWerewolfDayVote(room)
            }
          } else if (type === 'finish-vote') {
            if (!needHost()) return
            resolveWerewolfDayVote(room)
          } else if (type === 'settle') {
            if (!needHost()) return
            if (room.phase !== 'result') {
              g.voting = null
              const rawOutcome = evaluateWerewolfOutcome(room) ?? { winner: 'draw', headline: '提前结束对局', summary: room.config.outcomes.draw }
              const finalOutcome = awardTeamOutcome(room, rawOutcome)
              pushJudgeLog(g, {
                day: g.day,
                kind: 'result',
                title: '对局结束',
                text: `房主提前结束了本局：${finalOutcome.headline}。${finalOutcome.winnerIds.length ? '（胜方全员 +1 分）' : ''}`,
              })
              g.outcome = finalOutcome
              room.phase = 'result'
            }
          }
        } else if (room.game?.kind === 'undercover') {
          const g = room.game
          if (type === 'next-prompt') {
            if (!needHost()) return
            g.promptCursor = (g.promptCursor + 1) % g.promptDeck.length
            const sec = g.promptDeck[g.promptCursor]?.seconds ?? room.config.turnSeconds
            g.deadline = Date.now() + sec * 1000
          } else if (type === 'start-vote') {
            if (!needHost()) return
            if (room.phase !== 'playing') return sendJson(res, 400, { error: '当前不在游戏中。' })
            g.voting = { votes: {} }
            g.lastVoteResult = null
          } else if (type === 'vote') {
            if (!player.alive) return sendJson(res, 403, { error: '已出局玩家本轮不能投票。' })
            if (!g.voting) return sendJson(res, 400, { error: '当前尚未开启投票。' })
            const targetId = str(body?.targetId, 40)
            const target = room.players.find(p => p.id === targetId && p.alive)
            if (!target) return sendJson(res, 400, { error: '投票对象无效。' })
            g.voting.votes[playerId] = targetId
            const aliveCount = room.players.filter(p => p.alive).length
            if (Object.keys(g.voting.votes).length >= aliveCount) {
              resolveVote(room)
            }
          } else if (type === 'finish-vote') {
            if (!needHost()) return
            resolveVote(room)
          } else if (type === 'settle') {
            if (!needHost()) return
            if (room.phase !== 'result') {
              g.voting = null
              g.outcome = awardTeamOutcome(room, evaluateUndercoverOutcome(room, true))
              room.phase = 'result'
            }
          }
        } else if (room.game?.kind === 'truth-dare') {
          const g = room.game
          if (type === 'td-pick') {
            if (!needHost()) return
            const mode = body?.mode === 'dare' ? 'dare' : 'truth'
            const deck = mode === 'dare' ? (room.config.toolbox?.dares ?? []) : (room.config.toolbox?.truths ?? [])
            const target = room.players[randomInt(0, room.players.length)]
            g.round += 1
            g.mode = mode
            g.targetId = target.id
            g.prompt = deck.length ? deck[randomInt(0, deck.length)] : '现场即兴分享一个小故事或表演一个小才艺！'
          } else if (type === 'td-score') {
            if (!needHost()) return
            const delta = Number(body?.delta) > 0 ? 1 : 0
            const target = room.players.find(p => p.id === g.targetId)
            if (target) {
              target.score += delta
              g.history.unshift(`第 ${g.round} 轮 · ${target.name}${delta ? '完成挑战 +1 分' : '选择跳过'}`)
              g.history = g.history.slice(0, 12)
            }
          } else if (type === 'settle') {
            if (!needHost()) return
            room.phase = 'result'
          }
        } else if (room.game?.kind === 'tacit') {
          const g = room.game
          if (type === 'tacit-submit') {
            if (g.revealed) return sendJson(res, 400, { error: '本题已揭晓。' })
            const optIdx = Number(body?.optionIndex)
            const q = g.questions[g.cursor % g.questions.length]
            if (!Number.isInteger(optIdx) || optIdx < 0 || optIdx >= q.options.length) {
              return sendJson(res, 400, { error: '选项无效。' })
            }
            g.answers[playerId] = optIdx
            if (Object.keys(g.answers).length >= room.players.length) {
              g.revealed = true
              const counts = q.options.map((_, i) => Object.values(g.answers).filter(v => v === i).length)
              const maxCount = Math.max(...counts)
              const winningNames = []
              if (maxCount >= 2) {
                for (const p of room.players) {
                  if (counts[g.answers[p.id]] === maxCount) {
                    p.score += 1
                    winningNames.push(p.name)
                  }
                }
              }
              g.winners = winningNames
              g.history.unshift(`第 ${g.round} 题：${winningNames.length ? `${winningNames.join('、')} 默契 +1 分` : '大家各有所爱'}`)
              g.history = g.history.slice(0, 12)
            }
          } else if (type === 'tacit-reveal') {
            if (!needHost()) return
            if (!g.revealed) {
              g.revealed = true
              const q = g.questions[g.cursor % g.questions.length]
              const counts = q.options.map((_, i) => Object.values(g.answers).filter(v => v === i).length)
              const maxCount = Math.max(0, ...counts)
              const winningNames = []
              if (maxCount >= 2) {
                for (const p of room.players) {
                  if (Object.hasOwn(g.answers, p.id) && counts[g.answers[p.id]] === maxCount) {
                    p.score += 1
                    winningNames.push(p.name)
                  }
                }
              }
              g.winners = winningNames
              g.history.unshift(`第 ${g.round} 题：${winningNames.length ? `${winningNames.join('、')} 默契 +1 分` : '无人同频'}`)
              g.history = g.history.slice(0, 12)
            }
          } else if (type === 'tacit-next') {
            if (!needHost()) return
            g.round += 1
            g.cursor = (g.cursor + 1) % g.questions.length
            g.answers = {}
            g.revealed = false
            g.winners = []
          } else if (type === 'settle') {
            if (!needHost()) return
            room.phase = 'result'
          }
        } else if (room.game?.kind === 'lottery') {
          const g = room.game
          if (type === 'lottery-draw') {
            if (!needHost()) return
            const items = room.config.toolbox?.lotteryItems ?? []
            const picked = items.length ? items[randomInt(0, items.length)] : '喝一口水并给大家比个心'
            g.drawn = picked
            g.history.unshift(picked)
            g.history = g.history.slice(0, 12)
          } else if (type === 'settle') {
            if (!needHost()) return
            room.phase = 'result'
          }
        } else if (room.game?.kind === 'custom') {
          const g = room.game
          if (type === 'set-state') {
            if (!needHost()) return
            const serialized = JSON.stringify(body?.state ?? {})
            if (serialized.length > 128 * 1024) return sendJson(res, 413, { error: '房间状态数据过大。' })
            g.state = body?.state ?? {}
            g.version = (g.version || 0) + 1
          } else if (type === 'send') {
            const payload = body?.payload ?? body?.action ?? null
            const serialized = JSON.stringify(payload)
            if (serialized.length > 32 * 1024) return sendJson(res, 413, { error: '消息内容过大。' })
            g.messages.push({
              id: randomUUID().slice(0, 8),
              fromId: playerId,
              fromName: player.name,
              isHost: playerId === room.hostId,
              payload,
              at: Date.now(),
            })
            if (g.messages.length > 60) g.messages = g.messages.slice(-60)
            g.version = (g.version || 0) + 1
          } else if (type === 'leave') {
            room.players = room.players.filter(p => p.id !== playerId)
            const stream = room.streams.get(playerId)
            if (stream && !stream.destroyed) { try { stream.end() } catch {} }
            room.streams.delete(playerId)
            if (room.hostId === playerId && room.players.length > 0) {
              room.hostId = room.players[0].id
            }
            if (room.players.length === 0) {
              rooms.delete(room.code)
              return sendJson(res, 200, { ok: true, left: true })
            }
            g.version = (g.version || 0) + 1
            broadcast(room)
            return sendJson(res, 200, { ok: true, left: true })
          }
        }

        broadcast(room)
        return sendJson(res, 200, projectViewFor(room, playerId))
      }

      return sendJson(res, 404, { error: '未知的联机房间接口。' })
    },
  }
}
