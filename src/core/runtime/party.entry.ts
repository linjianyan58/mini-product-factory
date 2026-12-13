import {
  awardPoints,
  createPartyMatch,
  currentPrompt,
  drawNextPrompt,
  eliminatePlayer,
  hideAndAdvanceDeal,
  nextRound,
  revealCurrentRole,
  settleMatch,
  shuffle,
  type PartyMatch,
} from '../engines/party/run'
import type { PartyConfig, PartySubGame, PartyTeam, TacitQuestion } from '../engines/party/schema'
import { normalizeLiveOrigin } from '../live'
import { createRoomController, type RoomState } from './party-online'
import { saveShareCard } from './share'
import { button, cover, finishScreen, initLiveOps, mountAnnouncement, node, previewCommands, readProduct, reportComplete, saveImageButton, screen, staggerElement, text, themeRuntime } from './shell'

const product = readProduct<PartyConfig>()
const { info, config } = product
const liveOrigin = typeof window !== 'undefined' && window.parent === window && !('mpfDiagnostic' in window)
  ? normalizeLiveOrigin(product.live?.origin)
  : ''
let onlineController: { destroy: () => void } | undefined
themeRuntime(product)
initLiveOps(product, () => {
  if (stage === 'intro' && !onlineController) render(false)
})

const partyTeamNames: Record<PartyTeam, string> = {
  civilian: '好人 / 平民阵营',
  spy: '卧底 / 潜伏阵营',
  neutral: '中立 / 特殊阵营',
}

type Stage = 'intro' | 'deal' | 'round' | 'truth-dare' | 'tacit' | 'lottery' | 'result'
type CustomResult = {
  gameLabel: string
  headline: string
  summary: string
  badge: string
  rows: Array<{ name: string; tag: string; detail: string; stat: string }>
  history: string[]
  replay: () => void
}

let stage: Stage = 'intro'
let playerCount = Math.max(config.minPlayers, Math.min(config.maxPlayers, Math.min(4, config.maxPlayers)))
let playerNames: string[] = Array.from({ length: config.maxPlayers }, (_, i) => `玩家 ${i + 1}`)
let match: PartyMatch | undefined
let customResult: CustomResult | undefined
let timerId: number | undefined
let rollTimerId: number | undefined
let timerRunning = false
let sharedSecondsLeft = config.turnSeconds

// Truth or Dare state
let tdRound = 1
let tdPlayerIdx = 0
let tdTruthDeck: string[] = []
let tdDareDeck: string[] = []
let tdTruthCursor = 0
let tdDareCursor = 0
let tdCurrent: { kind: 'truth' | 'dare'; text: string } | undefined
let tdScores: Record<string, number> = {}
let tdHistory: string[] = []

// Tacit Challenge state
let tacitDeck: TacitQuestion[] = []
let tacitRound = 1
let tacitPlayerIdx = 0
let tacitPicks: Record<string, string> = {}
let tacitRevealed = false
let tacitScores: Record<string, number> = {}
let tacitMatches = 0
let tacitHistory: string[] = []

// Lottery state
let lotteryDeck: string[] = []
let lotteryCursor = 0
let lotteryRolling = false
let lotteryResult: { player?: string; slip?: string } | undefined
let lotteryHistory: string[] = []

const isToolbox = () => Boolean(config.toolbox?.enabled && config.toolbox.games.length > 0)
const isWerewolf = () => Boolean(config.werewolf?.enabled)
const activePlayerNames = () =>
  Array.from({ length: playerCount }, (_, i) => (playerNames[i] ?? '').trim() || `玩家 ${i + 1}`)

function stopTimer() {
  if (timerId !== undefined) {
    window.clearInterval(timerId)
    timerId = undefined
  }
  if (rollTimerId !== undefined) {
    window.clearInterval(rollTimerId)
    rollTimerId = undefined
  }
  timerRunning = false
  lotteryRolling = false
}

function formatClock(seconds: number) {
  const safe = Math.max(0, Math.floor(seconds))
  const m = Math.floor(safe / 60)
  const s = safe % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

function createCountdownWidget(totalSeconds: number, getLeft: () => number, setLeft: (v: number) => void) {
  const box = node('section', 'party-timer-box')
  const row = node('div', 'party-timer-row')
  const display = node('strong', 'party-clock', formatClock(getLeft()))
  display.setAttribute('aria-live', 'off')
  const status = node('span', 'meta party-timer-status', getLeft() === 0 ? '本轮计时结束！' : (timerRunning ? '计时进行中' : '倒计时就绪'))
  row.append(display, status)
  const progress = node('progress', 'party-timer-bar')
  progress.max = Math.max(1, totalSeconds)
  progress.value = Math.max(0, Math.min(totalSeconds, getLeft()))
  const btns = node('div', 'actions')
  const toggleBtn = button(timerRunning ? '暂停计时' : '开始计时', () => {
    if (timerRunning) {
      stopTimer()
      toggleBtn.textContent = '继续计时'
      status.textContent = '已暂停'
      return
    }
    if (getLeft() <= 0) setLeft(totalSeconds)
    timerRunning = true
    toggleBtn.textContent = '暂停计时'
    status.textContent = '计时进行中'
    timerId = window.setInterval(() => {
      const left = getLeft()
      if (left <= 1) {
        setLeft(0)
        display.textContent = formatClock(0)
        progress.value = 0
        status.textContent = '本轮计时结束！'
        stopTimer()
        toggleBtn.textContent = '重新计时'
      } else {
        setLeft(left - 1)
        display.textContent = formatClock(left - 1)
        progress.value = left - 1
      }
    }, 1000)
  })
  const resetBtn = button('重置计时', () => {
    stopTimer()
    setLeft(totalSeconds)
    display.textContent = formatClock(totalSeconds)
    progress.value = totalSeconds
    status.textContent = '倒计时就绪'
    toggleBtn.textContent = '开始计时'
  }, 'secondary')
  btns.append(toggleBtn, resetBtn)
  box.append(row, progress, btns)
  return box
}

function resetAll() {
  stopTimer()
  match = undefined
  customResult = undefined
  stage = 'intro'
  render(true)
}

function startUndercover() {
  stopTimer()
  customResult = undefined
  match = createPartyMatch(config, activePlayerNames())
  stage = 'deal'
  render(true)
}

function startTruthDare() {
  stopTimer()
  customResult = undefined
  const names = activePlayerNames()
  tdRound = 1
  tdPlayerIdx = 0
  tdTruthDeck = shuffle(config.toolbox?.truths ?? [], Math.random)
  tdDareDeck = shuffle(config.toolbox?.dares ?? [], Math.random)
  tdTruthCursor = 0
  tdDareCursor = 0
  tdCurrent = undefined
  tdScores = Object.fromEntries(names.map(n => [n, 0]))
  tdHistory = []
  sharedSecondsLeft = config.turnSeconds
  stage = 'truth-dare'
  render(true)
}

function startTacit() {
  stopTimer()
  customResult = undefined
  const names = activePlayerNames()
  tacitDeck = shuffle(config.toolbox?.tacitQuestions ?? [], Math.random)
  tacitRound = 1
  tacitPlayerIdx = 0
  tacitPicks = {}
  tacitRevealed = false
  tacitScores = Object.fromEntries(names.map(n => [n, 0]))
  tacitMatches = 0
  tacitHistory = []
  sharedSecondsLeft = config.turnSeconds
  stage = 'tacit'
  render(true)
}

function startLottery() {
  stopTimer()
  customResult = undefined
  lotteryDeck = shuffle(config.toolbox?.lotteryItems ?? [], Math.random)
  lotteryCursor = 0
  lotteryRolling = false
  lotteryResult = undefined
  lotteryHistory = []
  stage = 'lottery'
  render(true)
}

function introScreen(container: HTMLElement) {
  const layout = node('div', 'party-front')
  cover(layout, info.cover)
  const copy = node('div', 'party-front-copy')
  text(copy, 'h1', info.name || '聚会小游戏')
  text(copy, 'p', info.subtitle, 'subtitle')
  text(copy, 'p', info.description, 'copy')
  text(copy, 'p', info.instructions || info.opening, 'copy')

  const toolbox = config.toolbox
  const meta = isWerewolf()
    ? [
        `${config.minPlayers}–${config.maxPlayers} 人`,
        `夜晚 ${config.werewolf?.nightSeconds ?? 45} 秒`,
        `白天 ${config.turnSeconds} 秒`,
        '免法官全自动主持',
      ].join(' · ')
    : isToolbox() && toolbox
      ? [
          `${config.minPlayers}–${config.maxPlayers} 人`,
          `${toolbox.truths.length + toolbox.dares.length} 条真心话大冒险`,
          `${toolbox.undercoverPairs.length} 组卧底词`,
          `${toolbox.tacitQuestions.length} 道默契题`,
        ].join(' · ')
      : [
          `${config.minPlayers}–${config.maxPlayers} 人`,
          `${config.rounds} 回合`,
          `每轮 ${config.turnSeconds} 秒`,
          `${config.prompts.length} 张题卡`,
        ].join(' · ')
  text(copy, 'p', meta, 'meta')

  function buildOnlineEntry() {
    const onlineBox = node('section', 'party-online-entry')
    const title = isWerewolf() ? '🐺 免法官全自动狼人杀 · 多人实时联机' : '🌐 多人实时联机（同桌 / 异地皆可）'
    onlineBox.append(node('h2', '', title))
    if (!liveOrigin) {
      const hint = isWerewolf()
        ? '工作台预览已隔离网络请求；正式导出 HTML 后，此处会显示「创建联机房间 / 加入房间」，房主开房生成二维码，好友扫码用手机接管夜晚行动与白天投票，天亮自动结算无需人工法官。'
        : '工作台预览已隔离网络请求；正式导出 HTML 后，此处可直接创建联网房间并生成二维码，好友扫码用手机看身份、参与投票与同步进程。'
      onlineBox.append(node('p', 'notice', hint))
      const previewRow = node('div', 'party-online-entry-row')
      const previewCreate = button('创建联机房间（导出 HTML 后可用）', () => {}, isWerewolf() ? 'primary' : 'secondary')
      previewCreate.disabled = true
      previewRow.append(previewCreate)
      onlineBox.append(previewRow)
      return onlineBox
    }

    onlineBox.append(node('p', 'notice', isWerewolf()
      ? '每人用自己的手机接管身份、夜晚行动与白天投票，天亮自动结算无需人工法官。'
      : '每人用自己的手机看私密身份和投票，朋友扫码免下载进房。'))
    const row = node('div', 'party-online-entry-row')
    const nickInput = document.createElement('input')
    nickInput.type = 'text'
    nickInput.placeholder = '你的昵称（默认 房主）'
    nickInput.maxLength = 16
    const codeInput = document.createElement('input')
    codeInput.type = 'text'
    codeInput.inputMode = 'numeric'
    codeInput.placeholder = '4位房间号'
    codeInput.maxLength = 4
    const statusMsg = node('p', 'notice')
    const rootApp = document.querySelector<HTMLElement>('#app')!

    const createBtn = button('创建联机房间', async () => {
      createBtn.disabled = true
      statusMsg.textContent = '正在创建联机房间…'
      try {
        const res = await fetch(`${liveOrigin}/api/public/rooms`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            hostName: nickInput.value.trim() || '房主',
            title: info.name,
            subtitle: info.subtitle,
            productId: product.live?.productId || '',
            config,
          }),
          mode: 'cors',
          credentials: 'omit',
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(typeof data.error === 'string' ? data.error : '创建房间失败')
        onlineController?.destroy()
        onlineController = createRoomController({
          session: { origin: liveOrigin, code: data.code, playerId: data.playerId, token: data.token },
          initialState: data.state as RoomState,
          mount: rootApp,
          onLeave: () => { onlineController = undefined; render(false) },
          onError: msg => { statusMsg.textContent = msg },
        })
      } catch (err) {
        statusMsg.textContent = err instanceof Error ? err.message : '无法连接联机服务器，可先用单机模式'
        createBtn.disabled = false
      }
    }, isWerewolf() ? 'primary' : 'secondary')

    const joinBtn = button('加入房间', async () => {
      const code = codeInput.value.trim()
      if (!/^\d{4}$/.test(code)) { statusMsg.textContent = '请输入 4 位数字房间号'; return }
      joinBtn.disabled = true
      statusMsg.textContent = '正在加入房间…'
      try {
        const res = await fetch(`${liveOrigin}/api/public/rooms/${code}/join`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: nickInput.value.trim() || '玩家' }),
          mode: 'cors',
          credentials: 'omit',
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(typeof data.error === 'string' ? data.error : '加入房间失败')
        onlineController?.destroy()
        onlineController = createRoomController({
          session: { origin: liveOrigin, code: data.code, playerId: data.playerId, token: data.token },
          initialState: data.state as RoomState,
          mount: rootApp,
          onLeave: () => { onlineController = undefined; render(false) },
          onError: msg => { statusMsg.textContent = msg },
        })
      } catch (err) {
        statusMsg.textContent = err instanceof Error ? err.message : '加入失败，请核对房间号'
        joinBtn.disabled = false
      }
    }, 'secondary')

    row.append(nickInput, createBtn, codeInput, joinBtn)
    onlineBox.append(row, statusMsg)
    return onlineBox
  }

  if (isWerewolf()) copy.append(buildOnlineEntry())

  const setup = node('div', 'party-setup')
  const countRow = node('div', 'party-count-row')
  countRow.append(node('span', 'party-setup-label', '本局人数'))
  const stepper = node('div', 'party-stepper')
  const countValue = node('strong', 'party-count-val', `${playerCount} 人`)
  const minus = button('−', () => {
    if (playerCount > config.minPlayers) {
      playerCount -= 1
      render(false)
    }
  }, 'secondary')
  minus.disabled = playerCount <= config.minPlayers
  minus.setAttribute('aria-label', '减少玩家人数')
  const plus = button('+', () => {
    if (playerCount < config.maxPlayers) {
      playerCount += 1
      render(false)
    }
  }, 'secondary')
  plus.disabled = playerCount >= config.maxPlayers
  plus.setAttribute('aria-label', '增加玩家人数')
  stepper.append(minus, countValue, plus)
  countRow.append(stepper)
  setup.append(countRow)

  const nameGrid = node('div', 'party-name-grid')
  for (let i = 0; i < playerCount; i++) {
    const field = node('label', 'party-name-field')
    field.append(node('span', '', `玩家 ${i + 1}`))
    const input = node('input')
    input.type = 'text'
    input.value = playerNames[i] ?? `玩家 ${i + 1}`
    input.placeholder = `玩家 ${i + 1}`
    input.maxLength = 16
    input.addEventListener('input', () => { playerNames[i] = input.value })
    field.append(input)
    nameGrid.append(field)
  }
  setup.append(nameGrid)
  copy.append(setup)

  if (isToolbox() && toolbox) {
    const picker = node('section', 'toolbox-lobby')
    text(picker, 'h2', '选择一款聚会游戏立即开局')
    const grid = node('div', 'toolbox-grid')
    const metaMap: Record<PartySubGame, { icon: string; title: string; desc: string; badge: string; start: () => void }> = {
      'truth-dare': {
        icon: '🎭',
        title: '真心话大冒险',
        desc: '轮流挑战真心话或大冒险，完成即得分',
        badge: `${toolbox.truths.length + toolbox.dares.length} 条题库`,
        start: startTruthDare,
      },
      undercover: {
        icon: '🕵️',
        title: '谁是卧底',
        desc: '自动随机抽词发牌、防偷看传阅、投票揪卧底',
        badge: `${toolbox.undercoverPairs.length} 组词对`,
        start: startUndercover,
      },
      tacit: {
        icon: '🤝',
        title: '默契挑战',
        desc: '轮流盲选同一道题，揭晓瞬间测出团队默契值',
        badge: `${toolbox.tacitQuestions.length} 道题目`,
        start: startTacit,
      },
      lottery: {
        icon: '🎲',
        title: '随机抽签',
        desc: '滚动抽选幸运玩家、趣味行动签或双抽组合',
        badge: `${toolbox.lotteryItems.length} 条签文`,
        start: startLottery,
      },
    }
    toolbox.games.forEach((gameId, idx) => {
      const cardInfo = metaMap[gameId]
      const card = node('button', 'toolbox-card')
      card.type = 'button'
      card.dataset.game = gameId
      staggerElement(card, idx)
      const head = node('div', 'toolbox-card-head')
      head.append(node('span', 'toolbox-card-icon', cardInfo.icon), node('span', 'toolbox-card-badge', cardInfo.badge))
      card.append(head, node('strong', 'toolbox-card-title', cardInfo.title), node('span', 'toolbox-card-desc', cardInfo.desc))
      card.addEventListener('click', cardInfo.start)
      grid.append(card)
    })
    picker.append(grid)
    copy.append(picker)
  } else {
    const actions = node('div', 'actions')
    const start = button(
      isWerewolf() ? '线下单机发牌（需人工法官）' : '开始发牌',
      startUndercover,
      isWerewolf() ? 'secondary' : 'primary',
    )
    start.dataset.action = 'start-deal'
    start.disabled = config.roles.length === 0 || config.prompts.length === 0
    actions.append(start)
    copy.append(actions)
  }

  if (!isWerewolf() && (liveOrigin || isToolbox())) copy.append(buildOnlineEntry())

  text(copy, 'p', info.disclaimer, 'notice')
  layout.append(copy)
  container.append(layout)
}

function dealScreen(container: HTMLElement) {
  if (!match) return resetAll()
  const active = match
  const current = active.players[active.dealIndex]
  if (!current) {
    stage = 'round'
    render(true)
    return
  }
  const head = node('div', 'party-phase-head')
  const dealTitlePrefix = isWerewolf() ? '月夜狼人杀 · 身份发牌' : '谁是卧底 · 身份发放'
  text(head, 'p', `${dealTitlePrefix} 第 ${active.dealIndex + 1} / ${active.players.length} 位`, 'meta')
  text(head, 'h1', `请将设备交给「${current.name}」`)
  container.append(head)

  const card = node('div', `party-secret-card ${active.revealed ? 'is-revealed' : 'is-masked'}`)
  if (!active.revealed) {
    text(card, 'p', '周围玩家请暂时移开视线，点击下方按钮秘密查看你的本局身份与能力。', 'copy')
    const actions = node('div', 'actions')
    actions.append(button('查看我的隐藏身份', () => {
      match = revealCurrentRole(active)
      render(true)
    }))
    card.append(actions)
  } else {
    text(card, 'p', partyTeamNames[current.team], 'party-team-pill')
    text(card, 'h2', current.roleName, 'party-role-title')
    if (current.secretWord.trim()) {
      const wordBox = node('div', 'party-secret-word')
      wordBox.append(node('span', 'meta', isWerewolf() ? '本局身份定位' : '本局密词'), node('strong', '', current.secretWord))
      card.append(wordBox)
    }
    if (current.hint.trim()) text(card, 'p', `提示：${current.hint}`, 'copy')
    if (current.description.trim()) text(card, 'p', current.description, 'notice')
    const isLast = active.dealIndex >= active.players.length - 1
    const actions = node('div', 'actions')
    const doneDealLabel = isLast
      ? (isWerewolf() ? '隐藏并进入第 1 天讨论' : '隐藏并开始第 1 回合')
      : '隐藏并交给下一位'
    actions.append(button(doneDealLabel, () => {
      match = hideAndAdvanceDeal(active)
      if (match.dealIndex >= match.players.length) stage = 'round'
      render(true)
    }))
    card.append(actions)
  }
  container.append(card)
  const foot = node('div', 'actions')
  foot.append(button(isToolbox() ? '返回百宝箱大厅' : '返回重设人数', resetAll, 'secondary'))
  container.append(foot)
}

function roundScreen(container: HTMLElement) {
  if (!match) return resetAll()
  const active = match
  const prompt = currentPrompt(active)
  const totalSeconds = prompt?.seconds ?? config.turnSeconds

  const head = node('div', 'party-phase-head')
  const roundMeta = isWerewolf()
    ? `第 ${active.round} 天 · 白天讨论与放逐投票`
    : `第 ${active.round} / ${active.maxRounds} 回合 · ${config.winMode === 'elimination' ? '谁是卧底 · 投票淘汰' : '积分竞速模式'}`
  text(head, 'p', roundMeta, 'meta')
  text(head, 'h1', isToolbox() ? '谁是卧底' : (info.name || '聚会回合'))
  container.append(head)

  const promptCard = node('section', 'party-prompt-card')
  if (prompt?.category.trim()) text(promptCard, 'p', prompt.category, 'party-team-pill')
  text(promptCard, 'h2', prompt?.text || '自由发言讨论，找出线索并推进本回合。', 'party-prompt-text')
  const promptActions = node('div', 'actions')
  if (config.allowSkip && active.promptDeck.length > 1) {
    promptActions.append(button('换一题', () => {
      stopTimer()
      match = drawNextPrompt(config, active)
      render(false)
    }, 'secondary'))
  }
  if (promptActions.childElementCount) promptCard.append(promptActions)
  container.append(promptCard)

  container.append(createCountdownWidget(
    totalSeconds,
    () => match?.secondsLeft ?? 0,
    val => { if (match) match = { ...match, secondsLeft: val } },
  ))

  const board = node('section', 'party-board')
  const boardTitle = config.winMode === 'elimination'
    ? (isWerewolf() ? '白天放逐投票（点击放逐得票最高玩家）' : '本轮投票淘汰（点击投出可疑玩家）')
    : '本轮玩家计分板'
  text(board, 'h2', boardTitle)
  const list = node('div', 'party-player-list')
  active.players.forEach((player, idx) => {
    const row = node('div', `party-player-row ${player.alive ? '' : 'is-out'}`)
    staggerElement(row, idx)
    const metaBox = node('div', 'party-player-meta')
    metaBox.append(node('strong', '', player.name))
    if (config.winMode === 'elimination') {
      metaBox.append(node('span', 'meta', player.alive ? '在场' : `已出局（${player.roleName}）`))
    } else {
      metaBox.append(node('span', 'meta', `当前积分：${player.score} 分`))
    }
    row.append(metaBox)
    if (config.winMode === 'elimination') {
      const voteBtn = button(player.alive ? (isWerewolf() ? '放逐此人' : '投出此人') : '已出局', () => {
        stopTimer()
        match = eliminatePlayer(config, active, player.id)
        if (match.finished) stage = 'result'
        render(true)
      }, 'secondary')
      voteBtn.disabled = !player.alive
      row.append(voteBtn)
    } else {
      const scoreActions = node('div', 'party-score-btns')
      const plus = button('+1 分', () => { match = awardPoints(active, player.id, 1); render(false) }, 'secondary')
      const minus = button('-1', () => { match = awardPoints(active, player.id, -1); render(false) }, 'secondary')
      minus.disabled = player.score <= 0
      scoreActions.append(minus, plus)
      row.append(scoreActions)
    }
    list.append(row)
  })
  board.append(list)
  container.append(board)

  const nav = node('div', 'actions split')
  const nextLabel = active.round >= active.maxRounds
    ? '结束并判定胜负'
    : isWerewolf()
      ? '进入下一天（天黑闭眼）'
      : (config.winMode === 'elimination' ? '本轮无人出局 · 下一回合' : '进入下一回合')
  nav.append(
    button('提前结算', () => {
      stopTimer()
      match = settleMatch(config, active)
      stage = 'result'
      render(true)
    }, 'secondary'),
    button(nextLabel, () => {
      stopTimer()
      match = nextRound(config, active)
      if (match.finished) stage = 'result'
      render(true)
    }),
  )
  container.append(nav)
  if (isToolbox()) {
    const back = node('div', 'actions')
    back.append(button('返回百宝箱大厅', resetAll, 'secondary'))
    container.append(back)
  }
}

function finishTruthDare() {
  stopTimer()
  const names = activePlayerNames()
  const top = Math.max(0, ...names.map(n => tdScores[n] ?? 0))
  const winners = names.filter(n => (tdScores[n] ?? 0) === top)
  const headline = top === 0
    ? '欢乐收官！大家都很淡定'
    : winners.length === 1 ? `${winners[0]} 摘得勇敢之星（${top} 分）` : `${winners.join('、')} 并列勇敢之星（${top} 分）`
  customResult = {
    gameLabel: '真心话大冒险',
    headline,
    summary: config.outcomes.pointsWin,
    badge: `完成 ${Math.min(tdRound, config.rounds)} 回合 · ${names.length} 人参与`,
    rows: names.map(name => ({
      name,
      tag: (tdScores[name] ?? 0) === top && top > 0 ? '本场 MVP' : '热心玩家',
      detail: `累计完成 ${tdScores[name] ?? 0} 次挑战`,
      stat: `${tdScores[name] ?? 0} 分`,
    })),
    history: tdHistory.slice(-12),
    replay: startTruthDare,
  }
  stage = 'result'
  render(true)
}

function truthDareScreen(container: HTMLElement) {
  const names = activePlayerNames()
  const currentName = names[tdPlayerIdx % names.length]
  const draw = (kind: 'truth' | 'dare') => {
    stopTimer()
    sharedSecondsLeft = config.turnSeconds
    if (kind === 'truth') {
      const textVal = tdTruthDeck[tdTruthCursor % Math.max(1, tdTruthDeck.length)] || '分享一件今天最让你开心的事！'
      tdTruthCursor += 1
      tdCurrent = { kind: 'truth', text: textVal }
    } else {
      const textVal = tdDareDeck[tdDareCursor % Math.max(1, tdDareDeck.length)] || '对右边玩家说三句真挚的夸奖！'
      tdDareCursor += 1
      tdCurrent = { kind: 'dare', text: textVal }
    }
    render(false)
  }
  const advance = (completed: boolean) => {
    stopTimer()
    if (completed) tdScores[currentName] = (tdScores[currentName] ?? 0) + 1
    if (tdCurrent) {
      tdHistory.push(`第 ${tdRound} 轮 · ${currentName}（${tdCurrent.kind === 'truth' ? '真心话' : '大冒险'}）：${completed ? '完成 +1 分' : '跳过'}`)
    }
    tdCurrent = undefined
    sharedSecondsLeft = config.turnSeconds
    if (tdPlayerIdx + 1 >= names.length) {
      tdPlayerIdx = 0
      if (tdRound >= config.rounds) return finishTruthDare()
      tdRound += 1
    } else {
      tdPlayerIdx += 1
    }
    render(true)
  }

  const head = node('div', 'party-phase-head')
  text(head, 'p', `真心话大冒险 · 第 ${tdRound} / ${config.rounds} 轮 · 当前玩家：${currentName}`, 'meta')
  text(head, 'h1', `轮到「${currentName}」接招！`)
  container.append(head)

  const pickCard = node('section', 'party-prompt-card')
  if (!tdCurrent) {
    text(pickCard, 'p', '请选择本轮挑战类型，系统将从内置 120 条题库中不重复随机抽题：', 'copy')
    const choices = node('div', 'actions')
    choices.append(
      button('💬 抽真心话', () => draw('truth')),
      button('🔥 抽大冒险', () => draw('dare')),
    )
    pickCard.append(choices)
  } else {
    text(pickCard, 'p', tdCurrent.kind === 'truth' ? '💬 真心话' : '🔥 大冒险', 'party-team-pill')
    text(pickCard, 'h2', tdCurrent.text, 'party-prompt-text')
    const btns = node('div', 'actions')
    btns.append(
      button('挑战完成（+1 分）', () => advance(true)),
      button('换一题', () => draw(tdCurrent!.kind), 'secondary'),
      button('跳过（0 分）', () => advance(false), 'secondary'),
    )
    pickCard.append(btns)
  }
  container.append(pickCard)

  container.append(createCountdownWidget(config.turnSeconds, () => sharedSecondsLeft, v => { sharedSecondsLeft = v }))

  const board = node('section', 'party-board')
  text(board, 'h2', '当前积分榜')
  const list = node('div', 'party-player-list')
  names.forEach((name, idx) => {
    const row = node('div', `party-player-row ${idx === tdPlayerIdx ? 'is-active-player' : ''}`)
    row.append(node('strong', '', `${name}${idx === tdPlayerIdx ? '（当前）' : ''}`), node('span', 'meta', `${tdScores[name] ?? 0} 分`))
    list.append(row)
  })
  board.append(list)
  container.append(board)

  const foot = node('div', 'actions split')
  foot.append(button('返回百宝箱大厅', resetAll, 'secondary'), button('提前结算', finishTruthDare, 'secondary'))
  container.append(foot)
}

function finishTacit() {
  stopTimer()
  const names = activePlayerNames()
  const totalRounds = Math.max(1, tacitRound)
  const ratio = Math.round((tacitMatches / totalRounds) * 100)
  const rank = ratio >= 75 ? '灵魂共鸣搭档' : ratio >= 45 ? '心有灵犀好友' : '欢喜冤家组合'
  const top = Math.max(0, ...names.map(n => tacitScores[n] ?? 0))
  customResult = {
    gameLabel: '默契挑战',
    headline: `${rank} · 默契率 ${ratio}%`,
    summary: `共完成 ${totalRounds} 道默契题，触发 ${tacitMatches} 次默契命中！`,
    badge: `最高个人积分 ${top} 分`,
    rows: names.map(name => ({
      name,
      tag: (tacitScores[name] ?? 0) === top && top > 0 ? '默契王' : '默契玩家',
      detail: `默契累计得分`,
      stat: `${tacitScores[name] ?? 0} 分`,
    })),
    history: tacitHistory.slice(-12),
    replay: startTacit,
  }
  stage = 'result'
  render(true)
}

function tacitScreen(container: HTMLElement) {
  const names = activePlayerNames()
  const q = tacitDeck[(tacitRound - 1) % Math.max(1, tacitDeck.length)]
  if (!q) return finishTacit()

  const head = node('div', 'party-phase-head')
  text(head, 'p', `默契挑战 · 第 ${tacitRound} / ${config.rounds} 题`, 'meta')
  text(head, 'h1', q.text)
  container.append(head)

  if (!tacitRevealed) {
    const currentName = names[tacitPlayerIdx]
    const card = node('section', 'party-secret-card')
    text(card, 'p', `秘密作答 · 第 ${tacitPlayerIdx + 1} / ${names.length} 位`, 'party-team-pill')
    text(card, 'h2', `请将设备交给「${currentName}」选择答案`, 'party-prompt-text')
    const opts = node('div', 'toolbox-choice-list')
    q.options.forEach((opt, idx) => {
      const btn = button(`${String.fromCharCode(65 + idx)}. ${opt}`, () => {
        stopTimer()
        tacitPicks[currentName] = opt
        if (tacitPlayerIdx + 1 >= names.length) {
          // Evaluate round tacit match
          const counts = new Map<string, number>()
          for (const val of Object.values(tacitPicks)) counts.set(val, (counts.get(val) ?? 0) + 1)
          const maxCount = Math.max(0, ...counts.values())
          if (maxCount === names.length) {
            tacitMatches += 1
            for (const n of names) tacitScores[n] = (tacitScores[n] ?? 0) + 2
            tacitHistory.push(`第 ${tacitRound} 题：全员一致选「${opt}」（满分默契 +2）`)
          } else if (maxCount >= 2) {
            tacitMatches += 1
            for (const [n, chosen] of Object.entries(tacitPicks)) {
              if ((counts.get(chosen) ?? 0) === maxCount) tacitScores[n] = (tacitScores[n] ?? 0) + 1
            }
            tacitHistory.push(`第 ${tacitRound} 题：${maxCount} 人达成局部默契（+1）`)
          } else {
            tacitHistory.push(`第 ${tacitRound} 题：全员各选不同，欢喜冤家！`)
          }
          tacitRevealed = true
        } else {
          tacitPlayerIdx += 1
        }
        sharedSecondsLeft = config.turnSeconds
        render(true)
      }, 'secondary')
      opts.append(btn)
    })
    card.append(opts)
    container.append(card)
    container.append(createCountdownWidget(config.turnSeconds, () => sharedSecondsLeft, v => { sharedSecondsLeft = v }))
  } else {
    const counts = new Map<string, number>()
    for (const val of Object.values(tacitPicks)) counts.set(val, (counts.get(val) ?? 0) + 1)
    const maxCount = Math.max(0, ...counts.values())
    const verdict = maxCount === names.length ? '💯 全员满分默契！每人 +2 分' : maxCount >= 2 ? `✨ ${maxCount} 位玩家心有灵犀！同选者 +1 分` : '😅 各自精彩！本轮无人同选'
    const card = node('section', 'party-prompt-card')
    text(card, 'p', '本轮答案揭晓', 'party-team-pill')
    text(card, 'h2', verdict, 'party-prompt-text')
    const grid = node('div', 'party-reveal-grid')
    names.forEach(name => {
      const cell = node('article', 'party-reveal-card')
      cell.append(node('strong', '', name), node('p', 'party-reveal-role', tacitPicks[name] || '未选择'), node('p', 'meta', `当前 ${tacitScores[name] ?? 0} 分`))
      grid.append(cell)
    })
    card.append(grid)
    const nav = node('div', 'actions')
    const isLast = tacitRound >= config.rounds
    nav.append(button(isLast ? '查看总默契战报' : '下一道默契题', () => {
      if (isLast) return finishTacit()
      tacitRound += 1
      tacitPlayerIdx = 0
      tacitPicks = {}
      tacitRevealed = false
      sharedSecondsLeft = config.turnSeconds
      render(true)
    }))
    card.append(nav)
    container.append(card)
  }

  const foot = node('div', 'actions split')
  foot.append(button('返回百宝箱大厅', resetAll, 'secondary'), button('提前结算', finishTacit, 'secondary'))
  container.append(foot)
}

function lotteryScreen(container: HTMLElement) {
  const names = activePlayerNames()
  const slips = lotteryDeck.length ? lotteryDeck : ['免死金牌：安全过关！']

  const head = node('div', 'party-phase-head')
  text(head, 'p', `随机抽签 · ${names.length} 位玩家 · ${slips.length} 条签文`, 'meta')
  text(head, 'h1', '聚会幸运抽签筒')
  container.append(head)

  const stageCard = node('section', `party-prompt-card lottery-stage ${lotteryRolling ? 'is-rolling' : ''}`)
  const resultTitle = node('h2', 'party-prompt-text lottery-display',
    lotteryResult
      ? [lotteryResult.player ? `🎯 ${lotteryResult.player}` : '', lotteryResult.slip || ''].filter(Boolean).join(' — ')
      : '点击下方任意按钮，开始随机滚动抽签！')
  stageCard.append(resultTitle)

  const spin = (mode: 'player' | 'slip' | 'both') => {
    stopTimer()
    lotteryRolling = true
    stageCard.classList.add('is-rolling')
    let ticks = 0
    const finish = () => {
      stopTimer()
      stageCard.classList.remove('is-rolling')
      const finalPlayer = mode !== 'slip' ? names[Math.floor(Math.random() * names.length)] : undefined
      const finalSlip = mode !== 'player' ? slips[lotteryCursor++ % slips.length] : undefined
      lotteryResult = { player: finalPlayer, slip: finalSlip }
      const entry = [finalPlayer ? `抽中「${finalPlayer}」` : '', finalSlip || ''].filter(Boolean).join(' · ')
      lotteryHistory.unshift(entry)
      lotteryHistory = lotteryHistory.slice(0, 10)
      render(false)
    }
    rollTimerId = window.setInterval(() => {
      ticks += 1
      const p = mode !== 'slip' ? names[Math.floor(Math.random() * names.length)] : ''
      const s = mode !== 'player' ? slips[Math.floor(Math.random() * slips.length)] : ''
      resultTitle.textContent = [p ? `🎯 ${p}` : '', s].filter(Boolean).join(' — ')
      if (ticks >= 8) finish()
    }, 65)
  }

  const btns = node('div', 'actions')
  btns.append(
    button('🎯 抽幸运玩家', () => spin('player')),
    button('🎋 抽行动签', () => spin('slip')),
    button('⚡ 玩家 + 行动双抽', () => spin('both'), 'secondary'),
  )
  stageCard.append(btns)
  container.append(stageCard)

  if (lotteryHistory.length > 0) {
    const log = node('section', 'party-history')
    text(log, 'h2', '最近抽签记录')
    const ul = node('ul')
    for (const line of lotteryHistory) ul.append(node('li', '', line))
    log.append(ul)
    container.append(log)
  }

  const foot = node('div', 'actions')
  foot.append(button('返回百宝箱大厅', resetAll, 'secondary'))
  container.append(foot)
}

function resultScreen(container: HTMLElement) {
  if (customResult) {
    const res = customResult
    const head = node('header', 'party-result-head')
    text(head, 'p', `${res.gameLabel} · 战报揭晓`, 'party-team-pill')
    text(head, 'h1', res.headline)
    text(head, 'p', res.summary, 'copy')
    head.append(node('p', 'meta report-match', res.badge))
    container.append(head)

    const reveal = node('section', 'party-reveal-section')
    text(reveal, 'h2', '玩家表现复盘')
    const table = node('div', 'party-reveal-grid')
    res.rows.forEach((row, idx) => {
      const item = node('article', 'party-reveal-card')
      staggerElement(item, idx)
      const top = node('div', 'party-reveal-top')
      top.append(node('strong', '', row.name), node('span', 'meta', row.tag))
      item.append(top)
      text(item, 'p', row.detail, 'party-reveal-role')
      text(item, 'p', row.stat, 'meta')
      table.append(item)
    })
    reveal.append(table)
    container.append(reveal)

    if (res.history.length > 0) {
      const log = node('section', 'party-history')
      text(log, 'h2', '精彩记录')
      const ul = node('ul')
      for (const line of res.history) ul.append(node('li', '', line))
      log.append(ul)
      container.append(log)
    }

    const footer = node('footer', 'party-result-footer')
    text(footer, 'p', info.resultNote, 'copy')
    const actions = node('div', 'actions')
    const status = node('p', 'notice')
    const save = saveImageButton('保存战报图片', () => saveShareCard(product, {
      name: res.headline,
      subtitle: `${info.name} · ${res.gameLabel}`,
      image: info.cover,
      keywords: res.rows.slice(0, 4).map(r => r.name),
    }, {
      engine: 'party',
      badge: res.badge,
      summary: res.summary,
      metrics: res.rows.slice(0, 4).map(r => ({ label: r.name, text: r.stat })),
    }), status)
    actions.append(save, button('再来一局', res.replay, 'secondary'), button('返回百宝箱大厅', resetAll, 'secondary'))
    footer.append(actions, status)
    text(footer, 'p', info.disclaimer, 'notice')
    container.append(footer)
    return
  }

  if (!match || !match.outcome) return resetAll()
  const active = match
  const outcome = active.outcome!
  const head = node('header', 'party-result-head')
  const resultPill = isToolbox() ? '谁是卧底 · 战报揭晓' : isWerewolf() ? '狼人杀战报揭晓' : '聚会战报揭晓'
  text(head, 'p', resultPill, 'party-team-pill')
  text(head, 'h1', outcome.headline)
  text(head, 'p', outcome.summary, 'copy')
  head.append(node('p', 'meta report-match', `共进行 ${active.round} 回合 · ${active.players.length} 名玩家`))
  container.append(head)

  const reveal = node('section', 'party-reveal-section')
  text(reveal, 'h2', '全员隐藏身份复盘')
  const table = node('div', 'party-reveal-grid')
  active.players.forEach((player, idx) => {
    const item = node('article', 'party-reveal-card')
    staggerElement(item, idx)
    const top = node('div', 'party-reveal-top')
    top.append(node('strong', '', player.name), node('span', 'meta', partyTeamNames[player.team]))
    item.append(top)
    const secretLabel = player.secretWord ? (isWerewolf() ? ` · ${player.secretWord}` : ` · 密词「${player.secretWord}」`) : ''
    text(item, 'p', `${player.roleName}${secretLabel}`, 'party-reveal-role')
    const stat = config.winMode === 'elimination' ? (player.alive ? '存活至终局' : '中途出局') : `总得分 ${player.score} 分`
    text(item, 'p', stat, 'meta')
    table.append(item)
  })
  reveal.append(table)
  container.append(reveal)

  if (active.history.length > 0) {
    const log = node('section', 'party-history')
    text(log, 'h2', '对局记录')
    const ul = node('ul')
    for (const line of active.history) ul.append(node('li', '', line))
    log.append(ul)
    container.append(log)
  }

  const footer = node('footer', 'party-result-footer')
  text(footer, 'p', info.resultNote, 'copy')
  const actions = node('div', 'actions')
  const status = node('p', 'notice')
  const metrics = active.players.slice(0, 4).map(p => ({
    label: p.name,
    text: config.winMode === 'elimination' ? p.roleName : `${p.score} 分`,
  }))
  const save = saveImageButton('保存战报图片', () => saveShareCard(product, {
    name: outcome.headline,
    subtitle: info.name || '聚会战报',
    image: info.cover,
    keywords: active.players.slice(0, 4).map(p => p.name),
  }, {
    engine: 'party',
    badge: `第 ${active.round} 回合结算`,
    summary: outcome.summary,
    metrics,
  }), status)
  actions.append(
    save,
    button(isToolbox() ? '换词再来一局' : '再来一局', startUndercover, 'secondary'),
    button(isToolbox() ? '返回百宝箱大厅' : '调整人数', resetAll, 'secondary'),
  )
  footer.append(actions, status)
  text(footer, 'p', info.disclaimer, 'notice')
  container.append(footer)
  mountAnnouncement(container)
}

function render(moveFocus = false, trackResult = true) {
  const container = screen(`screen-party screen-${stage}`)
  if (stage === 'deal') dealScreen(container)
  else if (stage === 'round') roundScreen(container)
  else if (stage === 'truth-dare') truthDareScreen(container)
  else if (stage === 'tacit') tacitScreen(container)
  else if (stage === 'lottery') lotteryScreen(container)
  else if (stage === 'result') {
    if (trackResult) reportComplete()
    resultScreen(container)
  } else introScreen(container)
  finishScreen(container, moveFocus)
}

previewCommands({
  'mpf:reset': resetAll,
  'mpf:content': () => {
    stopTimer()
    customResult = undefined
    match = createPartyMatch(config, activePlayerNames())
    match = revealCurrentRole(match)
    stage = 'deal'
    render(false)
  },
  'mpf:choice': () => {
    stopTimer()
    customResult = undefined
    match = createPartyMatch(config, activePlayerNames())
    stage = 'round'
    render(false)
  },
  'mpf:result': () => {
    stopTimer()
    customResult = undefined
    const sample = createPartyMatch(config, activePlayerNames())
    match = settleMatch(config, sample)
    stage = 'result'
    render(false, false)
  },
})

render()
