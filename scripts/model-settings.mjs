import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto'
import { readFileSync, renameSync, unlinkSync, writeFileSync, openSync, fsyncSync, closeSync } from 'node:fs'
import { configuredModels, isSameOrigin, readRequest, sendJson } from './model-gateway.mjs'

const keys = { agnes:'AGNES_API_KEY', agnesImage:'AGNES_IMAGE_API_KEY', deepseek:'DEEPSEEK_API_KEY', mimo:'MIMO_API_KEY' }
const hash = value => createHash('sha256').update(value).digest()
const validKey = value => typeof value === 'string' && value.length <= 2048 && /^[!-~]+$/.test(value)
const validAdminHash = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value)
const validPasswordRecord = value => value && typeof value.salt === 'string' &&
  /^[0-9a-f]{32}$/.test(value.salt) && validAdminHash(value.digest)
const passwordDigest = (password,salt) => scryptSync(password,Buffer.from(salt,'hex'),32,{ N:32768,maxmem:64*1024*1024 })

function load(path) {
  if (!path) return { keys:{} }
  try {
    const record = JSON.parse(readFileSync(path,'utf8'))
    if (record.version !== 1 || (record.password ? !validPasswordRecord(record.password) : !validAdminHash(record.admin)) || !record.keys ||
      Object.entries(record.keys).some(([name,key]) => !Object.hasOwn(keys,name) || !validKey(key))) throw new Error()
    return record
  } catch (cause) {
    if (cause?.code === 'ENOENT') return { keys:{} }
    throw new Error('无法读取服务器模型设置。请检查配置文件与权限。')
  }
}
function save(path, record) {
  const temporary = path + '.' + randomUUID() + '.tmp'
  try {
    const descriptor = openSync(temporary,'wx',0o600)
    try { writeFileSync(descriptor,JSON.stringify(record)); fsyncSync(descriptor) }
    finally { closeSync(descriptor) }
    renameSync(temporary,path)
  } finally {
    try { unlinkSync(temporary) } catch (error) { if (error.code !== 'ENOENT') throw error }
  }
}

export function createModelSettings(env) {
  const path = env.FACTORY_MODEL_STATE_PATH
  const setup = env.FACTORY_MODEL_SETUP_CODE?.trim()
  const user = env.FACTORY_WORKSPACE_PATH ? 'admin' : env.FACTORY_ADMIN_USER || 'factory'
  const hosted = Boolean(env.FACTORY_WORKSPACE_PATH)
  const envAdmin = env.FACTORY_ADMIN_PASSWORD?.trim() ? hash(user + ':' + env.FACTORY_ADMIN_PASSWORD) : undefined
  let record = load(path)
  const effective = values => ({ ...env,...Object.fromEntries(Object.entries(values).map(([name,key]) => [keys[name],key])) })
  let models = configuredModels(effective(record.keys))
  const expected = () => envAdmin ?? (record.admin ? Buffer.from(record.admin,'hex') : undefined)
  const needsSetup = () => !(hosted && record.password || expected())
  const sessionVersion = () => record.password ? 'scrypt:' + record.password.salt + ':' + record.password.digest :
    expected()?.toString('hex')
  if ((models.text.size || models.image.size) && needsSetup()) {
    throw new Error('已配置服务器模型密钥。请先在服务器配置 FACTORY_ADMIN_PASSWORD，再启动工作台。')
  }
  const authorized = req => {
    const digest = expected()
    const auth = req.headers.authorization ?? ''
    return !digest || auth.startsWith('Basic ') && timingSafeEqual(digest,hash(Buffer.from(auth.slice(6),'base64')))
  }
  const verify = (name,password) => {
    if (name !== user || typeof password !== 'string' || password.length > 128) return false
    if (hosted && record.password) {
      const { salt,digest } = record.password
      return timingSafeEqual(Buffer.from(digest,'hex'),passwordDigest(password,salt))
    }
    const digest = expected()
    if (!digest) return false
    const names = envAdmin ? [user] : record.user ? [record.user] : [user,'factory']
    return names.some(item => timingSafeEqual(digest,hash(item + ':' + password)))
  }
  function changePassword(password) {
    if (!hosted || !path) throw new Error('Password store unavailable')
    const salt = randomBytes(16).toString('hex')
    const next = { version:1, user, keys:record.keys, password:{ salt,digest:passwordDigest(password,salt).toString('hex') } }
    save(path,next)
    record = next
  }
  function metadata() {
    const resolved = effective(record.keys)
    return { setupRequired: needsSetup(), user,
      configured:Object.fromEntries(Object.entries(keys).map(([name,variable]) => [name,Boolean(resolved[variable]?.trim())])) }
  }
  async function handle(req,res,onSave,canSave = () => authorized(req)) {
    if (!path || (needsSetup() && !setup)) return sendJson(res,404,{error:'此工作台未启用网页保存。'})
    if (req.method === 'GET') return sendJson(res,200,metadata())
    if (req.method !== 'PUT') return sendJson(res,405,{error:'请求方式不受支持。'})
    if (!req.headers.origin || !isSameOrigin(req) || (new URL(req.headers.origin).protocol !== 'https:' &&
      !['localhost','127.0.0.1','[::1]'].includes(new URL(req.headers.origin).hostname))) {
      return sendJson(res,403,{error:'请从工作台的 HTTPS 页面保存密钥。'})
    }
    if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      return sendJson(res,415,{error:'请求需要使用 JSON。'})
    }
    let body
    try { body = await readRequest(req) } catch { return sendJson(res,400,{error:'无法读取模型设置。'}) }
    const changes = body?.keys && typeof body.keys === 'object' && !Array.isArray(body.keys) ? Object.entries(body.keys) : []
    if (changes.some(([name,value]) => !Object.hasOwn(keys,name) || !validKey(value))) {
      return sendJson(res,400,{error:'请填写有效的 API Key。'})
    }
    if (!canSave()) return sendJson(res,401,{error:'请先登录工作台。'})
    const first = needsSetup()
    if (!first && !changes.length) return sendJson(res,400,{error:'请填写需要更新的 API Key。'})
    if (first && (typeof body.setupCode !== 'string' || !timingSafeEqual(hash(setup),hash(body.setupCode)))) {
      return sendJson(res,403,{error:'服务器初始化码不正确。'})
    }
    const minimum = env.FACTORY_WORKSPACE_PATH ? 8 : 12
    if (first && (typeof body.password !== 'string' || body.password.length < minimum || body.password.length > 128 ||
      !/^[!-~]+$/.test(body.password))) {
      return sendJson(res,400,{error:'工作台访问密码至少需要 ' + minimum + ' 位。'})
    }
    const next = { ...record,version:1,keys:{ ...record.keys,...Object.fromEntries(changes) } }
    if (first) {
      next.user = user
      next.admin = hash(user + ':' + body.password).toString('hex')
    } else if (!next.password && !next.admin && envAdmin) next.admin = envAdmin.toString('hex')
    try {
      const updated = configuredModels(effective(next.keys))
      save(path,next)
      record = next
      models = updated
      onSave(updated)
      return sendJson(res,200,{ ...metadata(),signInRequired:first })
    } catch {
      return sendJson(res,500,{error:'服务器未能保存，请检查密钥目录的写入权限与模型配置。'})
    }
  }
  return { models, authorized, verify, handle, needsSetup, sessionVersion, changePassword:path && hosted ? changePassword : undefined }
}
