import catalog from '../src/data/model-providers.json' with { type: 'json' }

const limit = 128 * 1024
const upstreamLimit = 16 * 1024 * 1024

function value(env, name) {
  return env[name]?.trim() || ''
}

function targetUrl(endpoint, route) {
  const url = new URL(endpoint)
  const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
  if (url.username || url.password || url.hash || (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback))) {
    throw new Error('上游 AI 接口必须使用 HTTPS，本机接口可用 HTTP。')
  }
  const path = url.pathname.replace(/\/+$/, '')
  url.pathname = path.endsWith(route) ? path : (path || '/v1') + route
  return url.href
}

export function configuredModels(env) {
  const specs = [
    ['text', 'agnes', 'AGNES_API_KEY', 'AGNES_TEXT_MODEL', 'AGNES_TEXT_ENDPOINT'],
    ['text', 'deepseek', 'DEEPSEEK_API_KEY', 'DEEPSEEK_MODEL', 'DEEPSEEK_ENDPOINT'],
    ['text', 'mimo', 'MIMO_API_KEY', 'MIMO_MODEL', 'MIMO_ENDPOINT'],
    ['image', 'agnes', 'AGNES_IMAGE_API_KEY', 'AGNES_IMAGE_MODEL', 'AGNES_IMAGE_ENDPOINT'],
  ]
  const models = { text: new Map(), image: new Map() }
  for (const [kind, provider, keyName, modelName, endpointName] of specs) {
    const key = value(env, keyName) || (kind === 'image' ? value(env, 'AGNES_API_KEY') : '')
    if (!key) continue
    const preset = catalog[kind][provider]
    const route = kind === 'text' ? '/chat/completions' : '/images/generations'
    models[kind].set(provider, {
      key, model: value(env, modelName) || preset.models[0], url: targetUrl(value(env, endpointName) || preset.endpoint, route),
    })
  }
  return models
}

export function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(data))
}

export function readRequest(req, maxLength = limit) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let length = 0
    req.on('data', chunk => {
      length += chunk.length
      if (length <= maxLength) chunks.push(chunk)
      else reject(new Error('request-too-large'))
    })
    req.once('aborted', () => reject(new Error('aborted')))
    req.once('error', reject)
    req.once('end', () => {
      if (length > maxLength) return
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))) }
      catch (error) { reject(error) }
    })
  })
}

async function readUpstream(response) {
  const chunks = []
  let length = 0
  for await (const chunk of response.body ?? []) {
    length += chunk.length
    if (length > upstreamLimit) throw new Error('upstream-too-large')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

export function isSameOrigin(req) {
  const site = req.headers['sec-fetch-site']
  if (site && site !== 'same-origin' && site !== 'none') return false
  if (!req.headers.origin) return true
  try {
    const origin = new URL(req.headers.origin)
    return ['http:', 'https:'].includes(origin.protocol) && origin.host === req.headers.host
  } catch { return false }
}

function upstreamBody(kind, provider, model, prompt, orientation = 'landscape') {
  if (kind === 'image') {
    const ratio = orientation === 'portrait' ? '2:3' : '3:2'
    return { model, prompt, size: '1K', ratio, return_base64: true }
  }
  const body = { model, stream: false, messages: [{ role: 'user', content: prompt }] }
  if (provider === 'deepseek') return { ...body, response_format: { type: 'json_object' }, thinking: { type: 'disabled' }, max_tokens: 16384 }
  if (provider === 'mimo' && /^mimo-v2\.6-(flash|pro|pro-ultraspeed)$/.test(model)) return {
    ...body, response_format: { type: 'json_object' }, max_completion_tokens: 16384,
  }
  return provider === 'agnes' ? { ...body, max_tokens: 16384 } : body
}

function clientResult(kind, payload, key) {
  if (kind === 'image') {
    const base64 = payload?.data?.[0]?.b64_json
    if (typeof base64 !== 'string' || !/^[a-z0-9+/]+={0,2}$/i.test(base64)) throw new Error('invalid image response')
    return { data: [{ b64_json: base64 }] }
  }
  const choice = payload?.choices?.[0]
  if (!choice || !choice.message) throw new Error('invalid text response')
  return { choices: [{
    finish_reason: typeof choice.finish_reason === 'string' ? choice.finish_reason.replaceAll(key, '[密钥已隐藏]') : null,
    message: {
      content: typeof choice.message.content === 'string' ? choice.message.content.replaceAll(key, '[密钥已隐藏]') : null,
      refusal: choice.message.refusal ? '模型拒绝了该请求。' : null,
    },
  }] }
}

export function createModelGateway(models, fetchUpstream = fetch) {
  const info = Object.fromEntries(Object.entries(models).map(([kind, entries]) => [
    kind, Object.fromEntries([...entries].map(([id, target]) => [id, target.model])),
  ]))
  return async (req, res, pathname) => {
    if (pathname === '/api/models' && req.method === 'GET') return sendJson(res, 200, info)
    const kind = pathname === '/api/models/text' ? 'text' : pathname === '/api/models/image' ? 'image' : undefined
    if (req.method !== 'POST' || !kind) return sendJson(res, 404, { error: '未知的模型接口。' })
    if (!isSameOrigin(req)) return sendJson(res, 403, { error: '请从工作台发起生成。' })
    if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      return sendJson(res, 415, { error: '请求需要使用 JSON。' })
    }

    let params
    try { params = await readRequest(req) }
    catch (error) { return sendJson(res, error.message === 'request-too-large' ? 413 : 400, { error: '无法读取生成请求。' }) }
    const cap = kind === 'text' ? 64000 : 6000
    if (!params || typeof params.provider !== 'string' || typeof params.prompt !== 'string' || !params.prompt.trim() || params.prompt.length > cap) {
      return sendJson(res, 400, { error: '请提供有效的服务商和提示词。' })
    }
    const target = models[kind].get(params.provider)
    if (!target) return sendJson(res, 503, { error: '服务器没有配置该模型。' })
    const orientation = params.orientation === 'portrait' ? 'portrait' : 'landscape'
    const controller = new AbortController()
    res.once('close', () => { if (!res.writableEnded) controller.abort() })
    try {
      const response = await fetchUpstream(target.url, {
        method: 'POST', headers: { Authorization: `Bearer ${target.key}`, 'Content-Type': 'application/json' },
        redirect: 'error', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(kind === 'image' ? 175000 : 85000)]),
        body: JSON.stringify(upstreamBody(kind, params.provider, target.model, params.prompt, orientation)),
      })
      if (!response.ok) {
        await response.body?.cancel().catch(() => {})
        return sendJson(res, response.status, { error: '模型服务拒绝了请求。' })
      }
      const result = clientResult(kind, await readUpstream(response), target.key)
      sendJson(res, 200, result)
    } catch {
      if (!res.destroyed) sendJson(res, 502, { error: '服务器未能从模型服务获取有效响应。' })
    }
  }
}
