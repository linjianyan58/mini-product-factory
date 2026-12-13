import { createHash, randomBytes } from 'node:crypto'
import { isSameOrigin, readRequest, sendJson } from './model-gateway.mjs'

export function createSessions(verify,changePassword,sessionVersion,store) {
  const failures = new Map()
  const hash = value => createHash('sha256').update(value).digest('hex')
  const credentialHash = () => {
    const version = sessionVersion()
    return version && hash('workspace-session:' + version)
  }
  const tokenFrom = req => /(?:^|;\s*)mpf_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie ?? '')?.[1]
  const cookie = (value,seconds,secure) => 'mpf_session=' + value + '; Path=/; Max-Age=' + seconds + '; HttpOnly; SameSite=Strict' + (secure ? '; Secure' : '')
  function authenticated(req) {
    const token = tokenFrom(req)
    const credential = credentialHash()
    return Boolean(token && credential && store.contains(hash(token),Date.now(),credential))
  }
  async function handle(req,res,action) {
    if (req.method !== 'POST') return sendJson(res,405,{error:'请求方式不受支持。'})
    if (!req.headers.origin || !isSameOrigin(req)) return sendJson(res,403,{error:'请在工作台登录。'})
    const origin = new URL(req.headers.origin)
    const secure = origin.protocol === 'https:'
    if (!secure && !['localhost','127.0.0.1','[::1]'].includes(origin.hostname)) return sendJson(res,403,{error:'请使用 HTTPS 登录。'})
    if (action === 'logout') {
      const token = tokenFrom(req)
      if (token) store.remove(hash(token))
      res.setHeader('Set-Cookie',cookie('',0,secure))
      return sendJson(res,200,{authenticated:false})
    }
    const changing = action === 'password'
    if (changing && !authenticated(req)) return sendJson(res,401,{error:'请先登录工作台。'})
    if (changing && !changePassword) return sendJson(res,503,{error:'服务器尚未启用密码保存。'})
    if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      return sendJson(res,415,{error:'请求需要使用 JSON。'})
    }
    let input
    try { input = await readRequest(req,8192) } catch { return sendJson(res,400,{error:'登录数据格式无效。'}) }
    if (changing && !authenticated(req)) return sendJson(res,401,{error:'登录会话已失效，请重新登录。'})
    if (changing && (typeof input?.newPassword !== 'string' || input.newPassword.length < 8 || input.newPassword.length > 128 ||
      /[\x00-\x1f\x7f]/.test(input.newPassword))) return sendJson(res,400,{error:'新密码需为 8–128 位。'})
    const now = Date.now()
    const local = ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)
    const address = (local && typeof req.headers['x-real-ip'] === 'string' ? req.headers['x-real-ip'] : req.socket.remoteAddress ?? '').slice(0,64)
    if (failures.size >= 2048) for (const [key,entry] of failures) if (entry.until <= now) failures.delete(key)
    if (failures.size >= 2048 && !failures.has(address)) return sendJson(res,429,{error:'登录请求过多，请稍后再试。'})
    const entry = failures.get(address)
    if (entry && entry.until > now && entry.count >= 8) {
      return sendJson(res,429,{error:'登录尝试过多，请一分钟后再试。'})
    }
    if (!verify(changing ? 'admin' : input?.username,changing ? input?.currentPassword : input?.password)) {
      failures.set(address,entry && entry.until > now ? { ...entry,count:entry.count+1 } : { count:1,until:now+60_000 })
      return sendJson(res,changing ? 403 : 401,{error:changing ? '当前密码错误。' : '用户名或密码错误。'})
    }
    failures.delete(address)
    if (changing) {
      if (input.currentPassword === input.newPassword) return sendJson(res,400,{error:'新密码需与当前密码不同。'})
      try { changePassword(input.newPassword) }
      catch { return sendJson(res,500,{error:'服务器未能保存新密码，请稍后重试。'}) }
    }
    const seconds = 7*86400
    const token = randomBytes(32).toString('hex')
    store.add(hash(token),now,now+seconds*1000,credentialHash())
    res.setHeader('Set-Cookie',cookie(token,seconds,secure))
    return sendJson(res,200,{authenticated:true})
  }
  return { authenticated,handle }
}
