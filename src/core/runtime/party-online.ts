import { mountAnnouncement, reportComplete } from './live'
import { renderQrSvg } from './qr'

export type OnlinePlayer = {
  id: string
  name: string
  isHost: boolean
  alive: boolean
  score: number
  roleName?: string
  team?: string
  secretWord?: string
}

export type RoomState = {
  code: string
  title: string
  subtitle: string
  productId: string
  joinUrl: string
  phase: 'lobby' | 'playing' | 'result'
  isToolbox: boolean
  isWerewolf?: boolean
  games: string[]
  minPlayers: number
  maxPlayers: number
  me: {
    id: string
    name: string
    isHost: boolean
    alive: boolean
    score: number
    secret: { roleName: string; team: string; ability?: string; secretWord: string; hint: string; description: string } | null
  } | null
  players: OnlinePlayer[]
  game: Record<string, unknown> | null
  updatedAt: number
}

export type RoomSession = {
  origin: string
  code: string
  playerId: string
  token: string
}

export type JudgeLogEntry = {
  id: string
  day: number
  kind: 'night' | 'dawn' | 'vote' | 'result'
  title: string
  text: string
  detail?: string
}

const judgeKindLabels: Record<JudgeLogEntry['kind'], string> = {
  night: '夜晚',
  dawn: '天亮',
  vote: '投票',
  result: '终局',
}

const subGameMeta: Record<string, { icon: string; title: string; desc: string }> = {
  'truth-dare': { icon: '🎭', title: '真心话大冒险', desc: '全员同步随机点名与抽题，完成挑战加分' },
  undercover: { icon: '🕵️', title: '谁是卧底', desc: '每人手机私密看词、同步倒计时与匿名投票' },
  tacit: { icon: '🎯', title: '默契挑战', desc: '各自盲答同一选题，揭晓分布并给多数派加分' },
  lottery: { icon: '🎲', title: '随机抽签', desc: '房主实时抽签，全场同步查看结果与记录' },
}

export function createRoomController({
  session,
  initialState,
  mount,
  onLeave,
  onError,
}: {
  session: RoomSession
  initialState: RoomState
  mount: HTMLElement
  onLeave?: () => void
  onError?: (msg: string) => void
}) {
  let state: RoomState = initialState
  let secretHidden = false
  let selectedVote = ''
  let lastRoundKey = ''
  let lastStateSig = JSON.stringify(initialState)
  let reportedResult = false
  let countdownTimer: number | undefined
  let pollTimer: number | undefined
  let source: EventSource | undefined
  let closed = false

  function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', content = '') {
    const item = document.createElement(tag)
    if (className) item.className = className
    if (content) item.textContent = content
    return item
  }

  const article = el('article', 'screen screen-party screen-online')
  mount.replaceChildren(article)

  function stopPolling() {
    if (pollTimer) {
      window.clearInterval(pollTimer)
      pollTimer = undefined
    }
  }

  function btn(label: string, onClick: () => void, className = 'primary') {
    const button = el('button', className, label)
    button.type = 'button'
    button.addEventListener('click', onClick)
    return button
  }

  async function act(type: string, extra: Record<string, unknown> = {}) {
    try {
      const res = await fetch(`${session.origin}/api/public/rooms/${session.code}/action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playerId: session.playerId, token: session.token, type, ...extra }),
        mode: 'cors',
        credentials: 'omit',
      })
      const payload = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(typeof payload.error === 'string' ? payload.error : '操作失败')
      applyState(payload as RoomState)
    } catch (cause) {
      onError?.(cause instanceof Error ? cause.message : '操作失败')
    }
  }

  function applyState(next: RoomState) {
    if (closed) return
    const sig = JSON.stringify(next)
    if (sig === lastStateSig) return
    lastStateSig = sig
    const roundKey = next.game
      ? `${next.phase}-${String(next.game.kind)}-${String(next.game.round ?? next.game.day ?? '')}-${String(next.game.subPhase ?? '')}`
      : next.phase
    if (roundKey !== lastRoundKey) {
      lastRoundKey = roundKey
      selectedVote = ''
    }
    if (next.phase === 'result' && !reportedResult) {
      reportedResult = true
      reportComplete()
    } else if (next.phase !== 'result') {
      reportedResult = false
    }
    state = next
    render()
  }

  function startStream() {
    const url = `${session.origin}/api/public/rooms/${session.code}/stream?playerId=${encodeURIComponent(session.playerId)}&token=${encodeURIComponent(session.token)}`
    try {
      source = new EventSource(url)
      source.onopen = () => {
        stopPolling()
      }
      source.onmessage = event => {
        stopPolling()
        try { applyState(JSON.parse(event.data) as RoomState) } catch {}
      }
      source.onerror = () => {
        if (!pollTimer && !closed) {
          pollTimer = window.setInterval(async () => {
            try {
              const res = await fetch(`${session.origin}/api/public/rooms/${session.code}/state?playerId=${encodeURIComponent(session.playerId)}&token=${encodeURIComponent(session.token)}`, {
                mode: 'cors', credentials: 'omit', cache: 'no-store',
              })
              if (res.ok) applyState(await res.json() as RoomState)
            } catch {}
          }, 2500)
        }
      }
    } catch {
      pollTimer = window.setInterval(async () => {
        try {
          const res = await fetch(`${session.origin}/api/public/rooms/${session.code}/state?playerId=${encodeURIComponent(session.playerId)}&token=${encodeURIComponent(session.token)}`, {
            mode: 'cors', credentials: 'omit', cache: 'no-store',
          })
          if (res.ok) applyState(await res.json() as RoomState)
        } catch {}
      }, 2500)
    }
  }

  function renderPlayersStrip(container: ParentNode, allowKick = false) {
    const box = el('section', 'party-online-players')
    box.append(el('h2', '', `房间成员（${state.players.length}/${state.maxPlayers}）`))
    const list = el('ul', 'party-online-player-list')
    for (const p of state.players) {
      const li = el('li', 'party-online-player-chip' + (p.alive ? '' : ' is-out'))
      const tag = p.isHost ? ' [房主]' : ''
      const meTag = p.id === state.me?.id ? '（我）' : ''
      const scoreTag = p.score > 0 ? ` · ${p.score}分` : ''
      const outTag = !p.alive ? ' · 已出局' : ''
      li.append(el('span', '', `${p.name}${tag}${meTag}${scoreTag}${outTag}`))
      if (allowKick && state.me?.isHost && !p.isHost) {
        const kick = btn('移出', () => void act('kick', { targetId: p.id }), 'secondary party-mini-btn')
        li.append(kick)
      }
      list.append(li)
    }
    box.append(list)
    container.append(box)
  }

  function renderJudgeBanner(container: ParentNode, judgeLogs: JudgeLogEntry[]) {
    if (!judgeLogs.length) return
    const latest = [...judgeLogs].reverse().find(item => item.kind === 'dawn' || item.kind === 'vote' || item.kind === 'result')
      ?? judgeLogs[judgeLogs.length - 1]
    if (!latest) return
    const banner = el('section', 'party-judge-banner')
    const head = el('div', 'party-judge-banner-head')
    head.append(el('span', `party-judge-badge is-${latest.kind}`, '🎙️ 法官最新播报'))
    head.append(el('strong', '', latest.title))
    banner.append(head)
    banner.append(el('p', 'party-judge-banner-text', latest.text))
    if (latest.detail) {
      banner.append(el('p', 'party-judge-detail', latest.detail))
    }
    container.append(banner)
  }

  function renderJudgeLog(container: ParentNode, judgeLogs: JudgeLogEntry[]) {
    if (!judgeLogs.length) return
    const box = el('section', 'party-judge-log')
    box.append(el('h2', '', `🎙️ 法官说话记录（${judgeLogs.length} 条）`))
    const list = el('div', 'party-judge-list')
    const reversed = [...judgeLogs].reverse()
    reversed.forEach((entry, index) => {
      const item = el('div', 'party-judge-item' + (index === 0 ? ' is-latest' : ''))
      const head = el('div', 'party-judge-item-head')
      head.append(el('span', `party-judge-badge is-${entry.kind}`, judgeKindLabels[entry.kind] ?? '播报'))
      head.append(el('strong', '', entry.title))
      item.append(head)
      item.append(el('p', 'party-judge-item-text', entry.text))
      if (entry.detail) {
        item.append(el('p', 'party-judge-detail', entry.detail))
      }
      list.append(item)
    })
    box.append(list)
    container.append(box)
  }

  function render() {
    if (countdownTimer) { window.clearInterval(countdownTimer); countdownTimer = undefined }
    const frag = document.createDocumentFragment()
    const topBar = el('div', 'party-online-topbar')
    topBar.append(el('span', 'party-online-code-pill', `房间号 ${state.code}`))
    if (state.me) topBar.append(el('span', 'meta', `${state.me.name}${state.me.isHost ? ' · 房主' : ''}`))
    if (onLeave) {
      const leave = btn('退出联机', () => { destroy(); onLeave() }, 'secondary party-mini-btn')
      topBar.append(leave)
    }
    frag.append(topBar)

    const isHost = Boolean(state.me?.isHost)

    if (state.phase === 'lobby') {
      frag.append(el('h1', '', state.title || '聚会联机房间'))
      if (state.subtitle) frag.append(el('p', 'subtitle', state.subtitle))

      const invite = el('section', 'party-online-invite')
      const qrSvg = renderQrSvg(state.joinUrl)
      if (qrSvg) {
        const qrBox = el('div', 'party-online-qr')
        qrBox.innerHTML = qrSvg
        invite.append(qrBox)
      }
      const inviteInfo = el('div', 'party-online-invite-copy')
      inviteInfo.append(el('p', 'party-online-code-big', state.code))
      inviteInfo.append(el('p', 'notice', '让朋友用手机微信/相机扫码，或打开下方链接输入房间号加入（免下载）'))
      const copyBtn = btn('复制邀请链接', async () => {
        try {
          await navigator.clipboard.writeText(`加入聚会房间 ${state.code}：${state.joinUrl}`)
          copyBtn.textContent = '已复制邀请信息'
          window.setTimeout(() => { copyBtn.textContent = '复制邀请链接' }, 1800)
        } catch {
          copyBtn.textContent = state.joinUrl
        }
      }, 'secondary')
      inviteInfo.append(copyBtn)
      invite.append(inviteInfo)
      frag.append(invite)

      renderPlayersStrip(frag, true)

      if (isHost) {
        if (state.isToolbox) {
          const picker = el('section', 'toolbox-lobby')
          picker.append(el('h2', '', '选择玩法立即全员开局'))
          const grid = el('div', 'toolbox-grid')
          for (const gId of state.games) {
            const meta = subGameMeta[gId]
            if (!meta) continue
            const card = el('button', 'toolbox-card') as HTMLButtonElement
            card.type = 'button'
            card.disabled = gId === 'undercover' && state.players.length < 2
            card.append(el('span', 'toolbox-card-icon', meta.icon))
            card.append(el('strong', 'toolbox-card-title', meta.title))
            card.append(el('span', 'toolbox-card-desc', meta.desc))
            card.addEventListener('click', () => {
              if (gId === 'truth-dare') void act('start-game', { game: 'truth-dare', mode: 'truth' })
              else void act('start-game', { game: gId })
            })
            grid.append(card)
          }
          picker.append(grid)
          frag.append(picker)
        } else if (state.isWerewolf) {
          const actions = el('div', 'actions')
          const startBtn = btn('开启免法官狼人杀', () => void act('start-game', { game: 'werewolf' }))
          startBtn.disabled = state.players.length < 3
          actions.append(startBtn)
          if (state.players.length < 3) frag.append(el('p', 'notice', '至少 3 人进入房间即可开启狼人杀（推荐 4–12 人）。'))
          frag.append(actions)
        } else {
          const actions = el('div', 'actions')
          const startBtn = btn('全员发牌开局', () => void act('start-game', { game: 'undercover' }))
          startBtn.disabled = state.players.length < 2
          actions.append(startBtn)
          if (state.players.length < 2) frag.append(el('p', 'notice', '至少 2 人进入房间后即可由房主开局。'))
          frag.append(actions)
        }
      } else {
        frag.append(el('p', 'notice', '等待房主开启游戏…人数到齐后全员手机将自动同步。'))
      }
    } else if (state.phase === 'playing' && state.game) {
      const g = state.game
      if (g.kind === 'undercover') {
        frag.append(el('h1', '', `第 ${String(g.round)} / ${String(g.maxRounds)} 回合 · 谁是卧底`))
        const secret = state.me?.secret
        if (secret) {
          const card = el('section', 'party-role-card')
          card.append(el('p', 'meta', '你的本局私密身份（仅你自己可见）'))
          if (secretHidden) {
            card.append(el('p', 'notice', '密词已隐藏，点击下方按钮可再次查看'))
          } else {
            card.append(el('h2', 'party-role-title', secret.secretWord || secret.roleName))
            if (secret.secretWord) card.append(el('p', 'meta', secret.roleName))
            if (secret.hint) card.append(el('p', 'copy', `提示：${secret.hint}`))
            if (secret.description) card.append(el('p', 'notice', secret.description))
          }
          const toggle = btn(secretHidden ? '显示我的密词' : '隐藏防止偷看', () => {
            secretHidden = !secretHidden
            render()
          }, 'secondary')
          card.append(toggle)
          frag.append(card)
        }

        const prompt = g.prompt as { category?: string; text?: string } | null
        if (prompt) {
          const pCard = el('section', 'party-prompt-card')
          pCard.append(el('p', 'meta', prompt.category || '本轮话题卡'))
          pCard.append(el('p', 'party-prompt-text', prompt.text || ''))
          if (typeof g.deadline === 'number') {
            const clock = el('p', 'party-clock', '')
            const updateClock = () => {
              const left = Math.max(0, Math.ceil(((g.deadline as number) - Date.now()) / 1000))
              const nextText = left > 0 ? `发言倒计时 ${left} 秒` : '发言时间到，准备投票'
              if (clock.textContent !== nextText) clock.textContent = nextText
            }
            updateClock()
            countdownTimer = window.setInterval(updateClock, 500)
            pCard.append(clock)
          }
          frag.append(pCard)
        }

        const lastVote = g.lastVoteResult as { text?: string } | null
        if (lastVote?.text) frag.append(el('p', 'notice party-vote-banner', lastVote.text))

        const voting = g.voting as { votedIds: string[]; myVote: string; totalAlive: number } | null
        if (voting) {
          const voteBox = el('section', 'party-vote-box')
          voteBox.append(el('h2', '', `匿名投票（已投 ${voting.votedIds.length}/${voting.totalAlive} 人）`))
          if (!state.me?.alive) {
            voteBox.append(el('p', 'notice', '你已出局，等待存活玩家完成本轮投票…'))
          } else {
            const list = el('div', 'party-vote-grid')
            for (const target of state.players.filter(p => p.alive && p.id !== state.me?.id)) {
              const picked = (voting.myVote || selectedVote) === target.id
              const item = btn(
                picked ? `已投：${target.name}` : `投给 ${target.name}`,
                () => {
                  selectedVote = target.id
                  void act('vote', { targetId: target.id })
                },
                picked ? 'primary' : 'secondary',
              )
              list.append(item)
            }
            voteBox.append(list)
          }
          frag.append(voteBox)
        }

        renderPlayersStrip(frag, false)

        if (isHost) {
          const hostActions = el('div', 'actions')
          if (!voting) {
            hostActions.append(btn('开启本轮投票', () => void act('start-vote')))
            hostActions.append(btn('换一张话题', () => void act('next-prompt'), 'secondary'))
          } else {
            hostActions.append(btn('立即亮票结算本轮', () => void act('finish-vote')))
          }
          hostActions.append(btn('提前结算本局', () => void act('settle'), 'secondary'))
          hostActions.append(btn('返回大厅', () => void act('back-lobby'), 'secondary'))
          frag.append(hostActions)
        }
      } else if (g.kind === 'truth-dare') {
        frag.append(el('h1', '', `${g.mode === 'dare' ? '🔥 大冒险' : '💬 真心话'} · 第 ${String(g.round)} 轮`))
        const card = el('section', 'party-prompt-card')
        card.append(el('p', 'meta', `本轮选中玩家：${String(g.targetName)}`))
        card.append(el('p', 'party-prompt-text', String(g.prompt || '')))
        frag.append(card)
        renderPlayersStrip(frag, false)
        if (isHost) {
          const actions = el('div', 'actions')
          actions.append(btn('完成挑战 +1 分', () => void act('td-score', { delta: 1 })))
          actions.append(btn('再抽真心话', () => void act('td-pick', { mode: 'truth' }), 'secondary'))
          actions.append(btn('再抽大冒险', () => void act('td-pick', { mode: 'dare' }), 'secondary'))
          actions.append(btn('结束结算', () => void act('settle'), 'secondary'))
          actions.append(btn('返回大厅', () => void act('back-lobby'), 'secondary'))
          frag.append(actions)
        }
      } else if (g.kind === 'tacit') {
        const q = g.question as { text: string; options: string[] }
        const submittedIds = (g.submittedIds as string[]) ?? []
        const myAnswer = g.myAnswer as number | null
        const revealed = Boolean(g.revealed)
        const counts = (g.counts as number[] | null) ?? []
        frag.append(el('h1', '', `🎯 默契挑战 · 第 ${String(g.round)} 题`))
        const card = el('section', 'party-prompt-card')
        card.append(el('p', 'party-prompt-text', q.text))
        card.append(el('p', 'meta', `已作答 ${submittedIds.length}/${state.players.length} 人`))
        const opts = el('div', 'actions story-choices')
        q.options.forEach((optText, idx) => {
          const countLabel = revealed ? `（${counts[idx] ?? 0} 票）` : ''
          const picked = myAnswer === idx
          const b = btn(`${optText}${countLabel}`, () => void act('tacit-submit', { optionIndex: idx }), picked ? 'primary' : 'secondary')
          b.disabled = revealed
          opts.append(b)
        })
        card.append(opts)
        if (revealed) {
          const winners = (g.winners as string[]) ?? []
          card.append(el('p', 'notice', winners.length ? `本轮默契之星：${winners.join('、')}（各 +1 分）` : '本轮大家各有所爱，未达成多数同频。'))
        }
        frag.append(card)
        renderPlayersStrip(frag, false)
        if (isHost) {
          const actions = el('div', 'actions')
          if (!revealed) actions.append(btn('立即揭晓答案', () => void act('tacit-reveal')))
          else actions.append(btn('下一道默契题', () => void act('tacit-next')))
          actions.append(btn('结束查看积分', () => void act('settle'), 'secondary'))
          actions.append(btn('返回大厅', () => void act('back-lobby'), 'secondary'))
          frag.append(actions)
        }
      } else if (g.kind === 'lottery') {
        frag.append(el('h1', '', '🎲 随机抽签转盘'))
        const card = el('section', 'party-prompt-card')
        card.append(el('p', 'party-prompt-text', String(g.drawn || '等待房主摇出第一支签…')))
        frag.append(card)
        const history = (g.history as string[]) ?? []
        if (history.length > 0) {
          const box = el('section', 'party-history')
          box.append(el('h2', '', '最近抽签记录'))
          const ul = el('ul')
          for (const line of history) ul.append(el('li', '', line))
          box.append(ul)
          frag.append(box)
        }
        if (isHost) {
          const actions = el('div', 'actions')
          actions.append(btn('再抽一签', () => void act('lottery-draw')))
          actions.append(btn('结束结算', () => void act('settle'), 'secondary'))
          actions.append(btn('返回大厅', () => void act('back-lobby'), 'secondary'))
          frag.append(actions)
        }
      } else if (g.kind === 'werewolf') {
        const subPhase = g.subPhase === 'day' ? 'day' : 'night'
        const nightStep = g.nightStep === 'witch' ? 'witch' : 'action'
        const dayNum = String(g.day ?? 1)
        const judgeLogs = (g.judgeLogs as JudgeLogEntry[] | undefined) ?? []
        frag.append(el('h1', '', `第 ${dayNum} ${subPhase === 'night' ? '夜 · 月夜行动' : '天 · 白天推理'}`))
        renderJudgeBanner(frag, judgeLogs)

        const secret = state.me?.secret
        const ability = secret?.ability || 'none'
        if (secret) {
          const card = el('section', 'party-role-card')
          card.append(el('p', 'meta', `你的本局身份（${state.me?.alive ? '存活' : '已出局'}）`))
          if (secretHidden) {
            card.append(el('p', 'notice', '身份已隐藏，点击下方按钮可重新查看'))
          } else {
            card.append(el('h2', 'party-role-title', secret.roleName))
            if (secret.hint) card.append(el('p', 'copy', secret.hint))
            const wolfMates = (g.wolfMates as Array<{ id: string; name: string; alive: boolean; voteTargetId: string }>) ?? []
            if (ability === 'wolf' && wolfMates.length > 0) {
              const matesText = wolfMates.map(w => {
                const targetName = w.voteTargetId ? (state.players.find(p => p.id === w.voteTargetId)?.name || '') : ''
                return `${w.name}${w.alive ? '' : '(出局)'}${targetName ? `→选${targetName}` : ''}`
              }).join(' · ')
              card.append(el('p', 'meta', `🐺 狼队友：${matesText}`))
            }
            const seerLogs = (g.seerLogs as Array<{ day: number; targetName: string; isWolf: boolean }>) ?? []
            if (ability === 'seer' && seerLogs.length > 0) {
              card.append(el('p', 'meta', `🔮 查验记录：${seerLogs.map(l => `第${l.day}夜 ${l.targetName}=${l.isWolf ? '狼人' : '好人'}`).join('；')}`))
            }
          }
          card.append(btn(secretHidden ? '显示我的身份' : '隐藏防止偷看', () => {
            secretHidden = !secretHidden
            render()
          }, 'secondary'))
          frag.append(card)
        }

        if (subPhase === 'night') {
          const nightBox = el('section', 'party-prompt-card')
          const progress = g.actorProgress as { done: number; total: number } | undefined
          if (!state.me?.alive) {
            nightBox.append(el('p', 'party-prompt-text', '🌙 你已出局，静待天亮结果…'))
          } else if (nightStep === 'action') {
            if (ability === 'wolf') {
              nightBox.append(el('p', 'meta', '🐺 狼人回合 · 请选择今晚要袭击的目标'))
              const mates = (g.wolfMates as Array<{ id: string; voteTargetId: string }>) ?? []
              const myChoice = mates.find(m => m.id === state.me?.id)?.voteTargetId || ''
              const grid = el('div', 'party-vote-grid')
              for (const t of state.players.filter(p => p.alive)) {
                const picked = myChoice === t.id
                grid.append(btn(picked ? `已选袭击：${t.name}` : `袭击 ${t.name}`, () => void act('ww-night-action', { action: 'kill', targetId: t.id }), picked ? 'primary' : 'secondary'))
              }
              nightBox.append(grid)
            } else if (ability === 'seer') {
              if (g.myNightDone) {
                nightBox.append(el('p', 'party-prompt-text', '🔮 今夜查验已完成，结果已记入上方身份卡，等待天亮…'))
              } else {
                nightBox.append(el('p', 'meta', '🔮 预言家回合 · 选择一名玩家查验阵营'))
                const grid = el('div', 'party-vote-grid')
                for (const t of state.players.filter(p => p.alive && p.id !== state.me?.id)) {
                  grid.append(btn(`查验 ${t.name}`, () => void act('ww-night-action', { action: 'check', targetId: t.id }), 'secondary'))
                }
                nightBox.append(grid)
              }
            } else if (ability === 'guard') {
              if (g.myNightDone) {
                nightBox.append(el('p', 'party-prompt-text', '🛡️ 今夜守护已生效，等待天亮…'))
              } else {
                const lastId = String(g.guardLastId || '')
                nightBox.append(el('p', 'meta', '🛡️ 守卫回合 · 选择今晚要守护的玩家（不可连守同一人）'))
                const grid = el('div', 'party-vote-grid')
                for (const t of state.players.filter(p => p.alive)) {
                  const b = btn(lastId === t.id ? `${t.name}（昨晚已守）` : `守护 ${t.name}`, () => void act('ww-night-action', { action: 'guard', targetId: t.id }), 'secondary')
                  b.disabled = lastId === t.id
                  grid.append(b)
                }
                nightBox.append(grid)
              }
            } else {
              nightBox.append(el('p', 'party-prompt-text', `🌙 天黑请闭眼，等待夜晚角色行动（进度 ${progress?.done ?? 0}/${progress?.total ?? 0}）…`))
            }
          } else {
            // witch step
            const witchState = g.witchState as { healLeft: boolean; poisonLeft: boolean; selfHealAllowed: boolean; victimId: string; victimName: string; done: boolean } | null
            if (ability === 'witch' && witchState && !witchState.done) {
              nightBox.append(el('p', 'meta', '🧪 女巫回合'))
              nightBox.append(el('p', 'party-prompt-text', witchState.victimName ? `今晚倒牌的是「${witchState.victimName}」，是否用药？` : '今晚狼人尚未锁定目标，是否使用毒药？'))
              const actions = el('div', 'party-vote-grid')
              if (witchState.healLeft && witchState.victimId) {
                const selfBlocked = witchState.victimId === state.me?.id && Number(g.day) > 1 && !witchState.selfHealAllowed
                const healBtn = btn(selfBlocked ? '无法自救' : `用解药救「${witchState.victimName}」`, () => void act('ww-witch-action', { choice: 'heal' }))
                healBtn.disabled = selfBlocked
                actions.append(healBtn)
              }
              if (witchState.poisonLeft) {
                for (const t of state.players.filter(p => p.alive && p.id !== state.me?.id)) {
                  actions.append(btn(`毒杀 ${t.name}`, () => void act('ww-witch-action', { choice: 'poison', targetId: t.id }), 'secondary'))
                }
              }
              actions.append(btn('本夜不用药', () => void act('ww-witch-action', { choice: 'pass' }), 'secondary'))
              nightBox.append(actions)
            } else {
              nightBox.append(el('p', 'party-prompt-text', '🧪 女巫正在睁眼考虑用药，请稍候即将天亮…'))
            }
          }
          frag.append(nightBox)
        } else {
          // day phase
          if (!judgeLogs.length && g.dawnMessage) frag.append(el('p', 'notice party-vote-banner', String(g.dawnMessage)))
          const prompt = g.prompt as { category?: string; text?: string } | null
          if (prompt) {
            const pCard = el('section', 'party-prompt-card')
            pCard.append(el('p', 'meta', prompt.category || '白天发言'))
            pCard.append(el('p', 'party-prompt-text', prompt.text || ''))
            if (typeof g.deadline === 'number') {
              const clock = el('p', 'party-clock', '')
              const updateClock = () => {
                const left = Math.max(0, Math.ceil(((g.deadline as number) - Date.now()) / 1000))
                const nextText = left > 0 ? `发言倒计时 ${left} 秒` : '讨论时间到，请开启放逐投票'
                if (clock.textContent !== nextText) clock.textContent = nextText
              }
              updateClock()
              countdownTimer = window.setInterval(updateClock, 500)
              pCard.append(clock)
            }
            frag.append(pCard)
          }
          const lastVote = g.lastVoteResult as { text?: string } | null
          if (!judgeLogs.length && lastVote?.text) frag.append(el('p', 'notice party-vote-banner', lastVote.text))

          const voting = g.voting as { votedIds: string[]; myVote: string; totalAlive: number } | null
          if (voting) {
            const voteBox = el('section', 'party-vote-box')
            voteBox.append(el('h2', '', `放逐投票（已投 ${voting.votedIds.length}/${voting.totalAlive} 人）`))
            if (!state.me?.alive) {
              voteBox.append(el('p', 'notice', '你已出局，等待存活玩家完成放逐投票…'))
            } else {
              const grid = el('div', 'party-vote-grid')
              for (const t of state.players.filter(p => p.alive)) {
                const picked = (voting.myVote || selectedVote) === t.id
                grid.append(btn(picked ? `已投：${t.name}` : `放逐 ${t.name}`, () => {
                  selectedVote = t.id
                  void act('vote', { targetId: t.id })
                }, picked ? 'primary' : 'secondary'))
              }
              voteBox.append(grid)
            }
            frag.append(voteBox)
          }
        }

        renderPlayersStrip(frag, false)
        renderJudgeLog(frag, judgeLogs)

        if (isHost) {
          const hostActions = el('div', 'actions')
          if (subPhase === 'night') {
            hostActions.append(btn('强制推进到下一步', () => void act('ww-advance')))
          } else if (!g.voting) {
            hostActions.append(btn('开启白天放逐投票', () => void act('start-vote')))
          } else {
            hostActions.append(btn('立即亮票放逐', () => void act('finish-vote')))
          }
          hostActions.append(btn('提前结算本局', () => void act('settle'), 'secondary'))
          hostActions.append(btn('返回大厅', () => void act('back-lobby'), 'secondary'))
          frag.append(hostActions)
        }
      }
    } else if (state.phase === 'result') {
      const outcome = state.game?.outcome as { headline?: string; summary?: string; winnerIds?: string[]; scoreDelta?: number } | null
      frag.append(el('p', 'meta', '联机对局结束'))
      frag.append(el('h1', '', outcome?.headline || `${state.title || '聚会游戏'} · 结算榜`))
      if (outcome?.summary) frag.append(el('p', 'copy', outcome.summary))

      const reveal = el('section', 'party-reveal')
      reveal.append(el('h2', '', '全员身份与积分揭晓'))
      const list = el('div', 'party-reveal-list')
      const winnerSet = new Set(outcome?.winnerIds ?? [])
      const delta = outcome?.scoreDelta ?? 0
      const sorted = [...state.players].sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score
        const aWin = winnerSet.has(a.id) ? 1 : 0
        const bWin = winnerSet.has(b.id) ? 1 : 0
        if (bWin !== aWin) return bWin - aWin
        return Number(b.alive) - Number(a.alive)
      })
      for (const p of sorted) {
        const isWinner = winnerSet.has(p.id)
        const row = el('div', 'party-reveal-row' + (isWinner ? ' is-winner' : ''))
        const rolePart = p.roleName ? ` · ${p.roleName}${p.secretWord ? `（${p.secretWord}）` : ''}` : ''
        row.append(el('strong', '', p.name))
        const detail = el('span', 'meta', `${p.score} 分`)
        if (isWinner && delta > 0) {
          detail.append(el('span', 'party-score-gain', `（本局 +${delta}）`))
        }
        detail.append(`${rolePart}${p.alive ? '' : ' · 已出局'}`)
        row.append(detail)
        list.append(row)
      }
      reveal.append(list)
      frag.append(reveal)

      const judgeLogs = (state.game?.judgeLogs as JudgeLogEntry[] | undefined) ?? []
      const history = (state.game?.history as string[]) ?? []
      if (judgeLogs.length > 0) {
        renderJudgeLog(frag, judgeLogs)
      } else if (history.length) {
        const log = el('section', 'party-history')
        log.append(el('h2', '', '对局记录'))
        const ul = el('ul')
        for (const item of history) ul.append(el('li', '', item))
        log.append(ul)
        frag.append(log)
      }

      if (isHost) {
        const actions = el('div', 'actions')
        if (!state.isToolbox) {
          actions.append(btn('再来一局', () => void act('start-game', { game: state.isWerewolf ? 'werewolf' : 'undercover' })))
        }
        actions.append(btn('返回房间大厅', () => void act('back-lobby'), 'secondary'))
        frag.append(actions)
      } else {
        frag.append(el('p', 'notice', '等待房主开启下一局或返回大厅…'))
      }
    }

    article.className = `screen screen-party screen-online screen-${state.phase}`
    article.replaceChildren(frag)
    if (state.phase === 'result') {
      mountAnnouncement(article)
    }
  }

  function destroy() {
    closed = true
    if (countdownTimer) window.clearInterval(countdownTimer)
    stopPolling()
    source?.close()
  }

  startStream()
  render()
  return { destroy }
}
