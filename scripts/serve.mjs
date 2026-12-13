import { createReadStream } from 'node:fs'
import { access, readFile, stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createModelGateway, sendJson } from './model-gateway.mjs'
import { createModelSettings } from './model-settings.mjs'
import { openWorkspace } from './workspace-store.mjs'
import { createSessions } from './workspace-session.mjs'
import { openLiveOps } from './live-ops.mjs'
import { createPartyRooms } from './party-rooms.mjs'

const dist = fileURLToPath(new URL('../dist/', import.meta.url))
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.webp': 'image/webp' }

export function createWorkbenchServer({ env = process.env, fetchUpstream } = {}) {
  const settings = createModelSettings(env)
  let currentModels = settings.models
  const workspace = env.FACTORY_WORKSPACE_PATH ? openWorkspace(env.FACTORY_WORKSPACE_PATH,settings.needsSetup) : undefined
  const liveOps = workspace ? openLiveOps(workspace, { getModels: () => currentModels, fetchUpstream }) : undefined
  const partyRooms = createPartyRooms()
  const sessions = workspace && createSessions(settings.verify,settings.changePassword,settings.sessionVersion,workspace.sessions)
  let gateway = createModelGateway(settings.models,fetchUpstream)
  const server = createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    const url = new URL(req.url, 'http://localhost')
    const pathname = decodeURIComponent(url.pathname)
    if (pathname.startsWith('/api/public/rooms')) {
      try { return await partyRooms.handle(req, res, url) }
      catch {
        if (!res.headersSent && !res.destroyed) return sendJson(res, 500, { error: '联机房间服务异常。' })
        return res.destroy()
      }
    }
    if (liveOps && pathname.startsWith('/api/public/')) {
      try { return await liveOps.handlePublic(req, res, pathname) }
      catch {
        if (!res.headersSent && !res.destroyed) return sendJson(res, 500, { error: '公开接口处理失败。' })
        return res.destroy()
      }
    }
    if (liveOps && req.method === 'GET') {
      const playMatch = pathname.match(/^\/play\/([^/]+)\/?$/)
      if (playMatch) {
        const isAdmin = Boolean(sessions && sessions.authenticated(req))
        try { return liveOps.handlePlay(req, res, decodeURIComponent(playMatch[1]), isAdmin) }
        catch {
          if (!res.headersSent && !res.destroyed) return sendJson(res, 500, { error: '在线体验服务异常。' })
          return res.destroy()
        }
      }
      const shareMatch = pathname.match(/^\/s\/([^/]+)\/?$/)
      if (shareMatch) {
        try { return liveOps.handleShare(req, res, decodeURIComponent(shareMatch[1])) }
        catch {
          if (!res.headersSent && !res.destroyed) return sendJson(res, 500, { error: '分享体验服务异常。' })
          return res.destroy()
        }
      }
    }
    if (!workspace && !settings.authorized(req)) {
      res.setHeader('WWW-Authenticate', 'Basic realm="Mini Product Factory", charset="UTF-8"')
      return sendJson(res, 401, { error: '请输入工作台访问凭据。' })
    }
    try {
      if (workspace && sessions && pathname.startsWith('/api/')) {
        const signedIn = sessions.authenticated(req)
        if (pathname === '/api/login' || pathname === '/api/logout' || pathname === '/api/password') {
          return await sessions.handle(req,res,pathname.slice('/api/'.length))
        }
        if (pathname === '/api/workspace/status') return await workspace.handle(req,res,url,signedIn)
        const setupRoute = pathname === '/api/models/settings' && settings.needsSetup()
        if (!signedIn && !setupRoute) return sendJson(res,401,{error:'请先登录工作台。'})
        if (liveOps && pathname.startsWith('/api/workspace/live')) return await liveOps.handleAdmin(req,res,pathname)
        if (pathname.startsWith('/api/workspace')) return await workspace.handle(req,res,url,signedIn)
      }
      if (pathname === '/api/models/settings') return await settings.handle(req,res,
        models => { currentModels = models; gateway = createModelGateway(models,fetchUpstream) },
        sessions ? () => settings.needsSetup() || sessions.authenticated(req) : undefined)
      if (pathname.startsWith('/api/')) return await gateway(req, res, pathname)
      if (!['GET', 'HEAD'].includes(req.method)) return sendJson(res, 405, { error: '请求方式不受支持。' })
      const targetName = pathname === '/' ? '/index.html'
        : (pathname === '/shop' || pathname === '/shop/') ? '/shop.html'
        : (pathname === '/room' || pathname === '/room/') ? '/room.html'
        : pathname
      const file = resolve(dist, '.' + targetName)
      const path = relative(dist, file)
      if (path !== 'index.html' && path !== 'shop.html' && path !== 'room.html' && !path.startsWith(`assets${sep}`)) return sendJson(res, 404, { error: '文件不存在。' })
      const info = await stat(file).catch(() => undefined)
      if (!info?.isFile()) return sendJson(res, 404, { error: '文件不存在。' })
      if (workspace && path === 'index.html') {
        const signedIn = sessions.authenticated(req)
        const status = workspace.status(signedIn)
        const ready = status.authenticated && !status.setupRequired && !status.empty
        const hint = ready ? '<meta name="mpf-workspace-ready" content="yes">' : ''
        const html = (await readFile(file,'utf8')).replace('</head>','<meta name="mpf-storage" content="server">'+hint+'</head>')
        res.writeHead(200,{ 'Content-Type':mime['.html'],'Cache-Control':'no-store' })
        return res.end(req.method === 'HEAD' ? undefined : html)
      }
      res.writeHead(200, {
        'Content-Type': mime[extname(file)] || 'application/octet-stream', 'Content-Length': info.size,
        'Cache-Control': (path === 'index.html' || path === 'shop.html' || path === 'room.html') ? 'no-store' : 'private, max-age=31536000, immutable',
      })
      if (req.method === 'HEAD') return res.end()
      const stream = createReadStream(file)
      stream.once('error', () => res.destroy())
      stream.pipe(res)
    } catch {
      if (!res.headersSent && !res.destroyed) sendJson(res, 500, { error: '服务器无法处理此请求。' })
      else res.destroy()
    }
  })
  server.on('close', partyRooms.close)
  if (workspace) server.on('close',workspace.close)
  server.requestTimeout = 300_000
  return server
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await access(resolve(dist, 'index.html')).catch(() => { throw new Error('请先执行 npm run build。') })
    const host = process.env.FACTORY_HOST || '127.0.0.1'
    const port = Number(process.env.FACTORY_PORT || 4173)
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('FACTORY_PORT 无效。')
    const server = createWorkbenchServer()
    server.on('error', error => { console.error(error.message); process.exitCode = 1 })
    server.listen(port, host, () => console.log(`数字产品工厂已监听 http://${host}:${port}`))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
