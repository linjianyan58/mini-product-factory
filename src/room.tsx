import './core/runtime/player.css'
import './core/runtime/party.css'
import './room.css'
import { initLiveOps } from './core/runtime/live'
import { createRoomController, type RoomState } from './core/runtime/party-online'

const app = document.querySelector<HTMLElement>('#app')!
const params = new URLSearchParams(window.location.search)
const initialCode = (params.get('code') ?? '').replace(/\D/g, '').slice(0, 4)
const origin = window.location.origin

function renderJoinForm(defaultError = '') {
  const article = document.createElement('article')
  article.className = 'screen screen-party'

  const heading = document.createElement('h1')
  heading.textContent = '加入聚会联机房间'
  const sub = document.createElement('p')
  sub.className = 'subtitle'
  sub.textContent = '免下载游戏文件，输入 4 位房间号和你的昵称即可与好友实时同步游玩。'

  const form = document.createElement('form')
  form.className = 'room-join-box'

  const codeLabel = document.createElement('label')
  codeLabel.className = 'room-join-field'
  const codeSpan = document.createElement('span')
  codeSpan.textContent = '4 位房间号'
  const codeInput = document.createElement('input')
  codeInput.type = 'text'
  codeInput.inputMode = 'numeric'
  codeInput.maxLength = 4
  codeInput.required = true
  codeInput.value = initialCode
  codeInput.placeholder = '例如 4829'
  codeLabel.append(codeSpan, codeInput)

  const nameLabel = document.createElement('label')
  nameLabel.className = 'room-join-field'
  const nameSpan = document.createElement('span')
  nameSpan.textContent = '你的昵称'
  const nameInput = document.createElement('input')
  nameInput.type = 'text'
  nameInput.maxLength = 16
  nameInput.required = true
  nameInput.placeholder = '例如 小林'
  nameLabel.append(nameSpan, nameInput)

  const status = document.createElement('p')
  status.className = 'notice'
  status.setAttribute('role', 'alert')
  status.textContent = defaultError

  const submitBtn = document.createElement('button')
  submitBtn.type = 'submit'
  submitBtn.className = 'primary'
  submitBtn.textContent = '进入房间'

  form.append(codeLabel, nameLabel, submitBtn, status)
  form.addEventListener('submit', async event => {
    event.preventDefault()
    const code = codeInput.value.trim()
    const name = nameInput.value.trim()
    if (!/^\d{4}$/.test(code)) {
      status.textContent = '请输入正确的 4 位数字房间号。'
      return
    }
    if (!name) {
      status.textContent = '请输入你的昵称。'
      return
    }
    submitBtn.disabled = true
    status.textContent = '正在加入房间…'
    try {
      const res = await fetch(`${origin}/api/public/rooms/${code}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
        cache: 'no-store',
      })
      const payload = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(typeof payload.error === 'string' ? payload.error : '加入房间失败。')
      const state = payload.state as RoomState
      if (state.productId) {
        initLiveOps({
          info: { name: state.title, subtitle: state.subtitle, description: '', cover: '', opening: '', instructions: '', duration: '', resultNote: '', disclaimer: '', brand: '', price: '', originalPrice: '', audience: '', faq: '', showDisclaimer: true },
          live: { productId: state.productId, origin },
        })
      }
      createRoomController({
        session: { origin, code: payload.code, playerId: payload.playerId, token: payload.token },
        initialState: state,
        mount: app,
        onLeave: () => renderJoinForm(),
        onError: msg => {
          const banner = document.querySelector('.party-online-topbar')
          if (!banner) return
          const notice = document.createElement('p')
          notice.className = 'notice'
          notice.setAttribute('role', 'alert')
          notice.textContent = msg
          banner.after(notice)
        },
      })
    } catch (cause) {
      status.textContent = cause instanceof Error ? cause.message : '加入失败，请稍后重试。'
      submitBtn.disabled = false
    }
  })

  article.append(heading, sub, form)
  app.replaceChildren(article)
}

renderJoinForm()
