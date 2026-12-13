import { spawn } from 'node:child_process'
import { createHash, randomBytes, randomInt, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto'
import { isSameOrigin, readRequest, sendJson } from './model-gateway.mjs'

const SHOP_USER_COOKIE = 'mpf_shop_user'
const SHOP_SESSION_TTL_MS = 30 * 24 * 3600_000
const SHARE_TTL_MS = 3 * 24 * 3600_000
const maxHtmlUploadBytes = 32 * 1024 * 1024
const maxScreenshotBodyBytes = 2 * 1024 * 1024

function normalizeOrderNo(raw) {
  return typeof raw === 'string' ? raw.trim().replace(/[\s\-_]+/g, '').toUpperCase().slice(0, 48) : ''
}

async function recognizeXhsOrderScreenshot(screenshotDataUrl, models, fetchImpl = fetch) {
  const textMap = models?.text
  if (!textMap || typeof textMap.get !== 'function') {
    throw new Error('服务器尚未配置视觉识别模型，请联系管理员检查模型密钥设置。')
  }
  const available = []
  for (const prov of ['agnes', 'mimo']) {
    const cfg = textMap.get(prov)
    const url = cfg?.url || cfg?.endpoint
    const key = cfg?.key || cfg?.apiKey
    const model = cfg?.model || (prov === 'agnes' ? 'agnes-3.0-flash' : 'mimo-v2.6-flash')
    if (url && key) available.push({ prov, url, key, model })
  }
  if (!available.length) {
    throw new Error('服务器尚未配置可用的视觉识别模型（请先在设置中配置 Agnes 或 MiMo API Key）。')
  }

  const prompt = [
    '你是一个严谨的电商订单截图核验助手。请仔细查看这张小红书订单详情截图，严格只返回 JSON 对象（不要输出任何其他解释）：',
    '{"orderNo":"截图中的订单编号（只保留数字和字母，去掉空格；如果截图中没有订单编号则留空字符串）","status":"paid|unpaid|cancelled|refunded|unknown","statusText":"截图中看到的原始订单状态文字，例如交易成功、已发货、待付款、已取消、已退款","summary":"简短概括截图中的商品名称或金额（不超过40字）"}',
    '状态判断规则：',
    '- 看到 交易成功/已完成/已发货/待收货/已付款/已支付/待发货/待使用 -> "paid"',
    '- 看到 待付款/等待买家付款/未支付 -> "unpaid"',
    '- 看到 已取消/交易关闭/订单关闭 -> "cancelled"',
    '- 看到 已退款/退款成功/退款中/售后退款 -> "refunded"',
    '- 无法判断或非订单截图 -> "unknown"',
  ].join('\n')

  let lastError = '截图识别服务暂时不可用，请稍后重试。'
  for (const providerCfg of available) {
    try {
      const reqBody = {
        model: providerCfg.model,
        stream: false,
        temperature: 0,
        ...(providerCfg.prov === 'mimo' ? { max_completion_tokens: 400 } : { max_tokens: 400 }),
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: prompt },
              { type: 'image_url', image_url: { url: screenshotDataUrl } },
            ],
          },
        ],
      }
      const response = await fetchImpl(providerCfg.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${providerCfg.key}`,
        },
        body: JSON.stringify(reqBody),
        signal: AbortSignal.timeout(25_000),
      })
      if (!response.ok) {
        lastError = `截图识别服务暂时不可用（${providerCfg.prov} HTTP ${response.status}），请稍后重试。`
        continue
      }
      const payload = await response.json().catch(() => null)
      const content = payload?.choices?.[0]?.message?.content
      const rawText = typeof content === 'string'
        ? content
        : Array.isArray(content) ? content.map(c => c?.text || '').join('') : ''
      const match = rawText.match(/\{[\s\S]*\}/)
      if (!match) {
        lastError = '未能从截图中识别到有效的订单信息，请上传包含完整订单编号和订单状态的清晰截图。'
        continue
      }
      let parsed
      try { parsed = JSON.parse(match[0]) } catch {
        lastError = '截图识别结果解析失败，请重新上传清晰截图。'
        continue
      }
      const orderNo = normalizeOrderNo(parsed?.orderNo)
      const rawStatus = typeof parsed?.status === 'string' ? parsed.status.trim().toLowerCase() : 'unknown'
      const status = ['paid', 'unpaid', 'cancelled', 'refunded'].includes(rawStatus) ? rawStatus : 'unknown'
      const statusText = str(parsed?.statusText, 40)
      const summary = str(parsed?.summary, 120)
      return { orderNo, status, statusText, summary }
    } catch (cause) {
      lastError = cause instanceof Error ? cause.message : lastError
    }
  }
  throw new Error(lastError)
}

function parseCookies(req) {
  const raw = req.headers.cookie || ''
  const out = {}
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=')
    if (idx <= 0) continue
    const k = part.slice(0, idx).trim()
    const v = part.slice(idx + 1).trim()
    if (k) out[k] = decodeURIComponent(v)
  }
  return out
}

function isSecureReq(req) {
  const proto = req.headers['x-forwarded-proto']?.toString().split(',')[0].trim()
  return proto === 'https' || Boolean(req.socket?.encrypted)
}

function setShopUserCookie(res, token, req) {
  const parts = [
    `${SHOP_USER_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.floor(SHOP_SESSION_TTL_MS / 1000)}`,
  ]
  if (isSecureReq(req)) parts.push('Secure')
  res.setHeader('Set-Cookie', parts.join('; '))
}

function clearShopUserCookie(res, req) {
  const parts = [`${SHOP_USER_COOKIE}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0']
  if (isSecureReq(req)) parts.push('Secure')
  res.setHeader('Set-Cookie', parts.join('; '))
}

function hashShopPassword(password, salt) {
  return scryptSync(password, salt, 32).toString('hex')
}

function verifyShopPassword(password, salt, expectedHex) {
  const actual = Buffer.from(hashShopPassword(password, salt), 'hex')
  const expected = Buffer.from(expectedHex, 'hex')
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function renderGatePage({ badge = '数字产品展示馆', title, message, ctaLabel = '前往展示馆', ctaHref = '/shop' }) {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title><style>
*{box-sizing:border-box}body{margin:0;min-height:100dvh;display:grid;place-items:center;padding:24px;background:#f6f4ef;color:#15161c;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif}
.card{width:min(440px,100%);background:#fff;border:1px solid rgba(21,22,28,.08);border-radius:24px;padding:32px 26px;text-align:center;box-shadow:0 18px 48px rgba(21,22,28,.08);display:grid;gap:14px}
.badge{justify-self:center;padding:4px 12px;border-radius:999px;font-size:12px;font-weight:700;color:#434ce6;background:rgba(67,76,230,.1)}
h1{margin:0;font-size:22px;line-height:1.35}
p{margin:0;font-size:14.5px;color:#666a78;line-height:1.65}
a.btn{margin-top:6px;display:inline-flex;align-items:center;justify-content:center;padding:13px 20px;border-radius:14px;background:linear-gradient(135deg,#434ce6,#6246ea);color:#fff;font-size:15px;font-weight:700;text-decoration:none;box-shadow:0 8px 20px rgba(67,76,230,.28)}
.sub{font-size:12.5px;color:#8a8e9c}
</style></head><body><main class="card"><span class="badge">${escapeHtml(badge)}</span><h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p><a class="btn" href="${escapeHtml(ctaHref)}">${escapeHtml(ctaLabel)}</a><span class="sub">小红书搜「怪有用」 · 小红书号 26116966114</span></main></body></html>`
}

function compressShopImage(bytes) {
  return new Promise(resolve => {
    let settled = false
    const finish = (result) => {
      if (settled) return
      settled = true
      resolve(result)
    }
    let child
    try {
      child = spawn('ffmpeg', [
        '-hide_banner', '-loglevel', 'error',
        '-i', 'pipe:0',
        '-frames:v', '1',
        '-vf', "scale='min(720,iw)':-2",
        '-q:v', '4',
        '-f', 'image2pipe',
        '-vcodec', 'mjpeg',
        'pipe:1',
      ], { stdio: ['pipe', 'pipe', 'ignore'] })
    } catch {
      return finish(null)
    }
    const chunks = []
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL') } catch {}
      finish(null)
    }, 8000)
    child.stdout.on('data', chunk => chunks.push(chunk))
    child.on('error', () => { clearTimeout(timer); finish(null) })
    child.on('close', code => {
      clearTimeout(timer)
      if (code !== 0) return finish(null)
      const out = Buffer.concat(chunks)
      if (out.length > 512 && out.length < bytes.length) {
        return finish({ mime: 'image/jpeg', bytes: out })
      }
      finish(null)
    })
    child.stdin.on('error', () => {})
    child.stdin.end(bytes)
  })
}

const keyAlphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
function generateCardCode(prefix = 'GYY') {
  const cleanPrefix = str(prefix, 8).toUpperCase().replace(/[^A-Z0-9]/g, '') || 'GYY'
  const seg = () => Array.from({ length: 4 }, () => keyAlphabet[randomInt(0, keyAlphabet.length)]).join('')
  return `${cleanPrefix}-${seg()}-${seg()}`
}
function normalizeCardCode(raw) {
  return typeof raw === 'string' ? raw.trim().toUpperCase().replace(/\s+/g, '') : ''
}

const rateWindowMs = 60_000
const rateLimitMax = 120
const maxBodyBytes = 64 * 1024

function emptyAnnouncement(enabled = true) {
  return {
    enabled,
    badge: '更多体验',
    title: '喜欢这类小互动？来看看更多数字产品',
    body: '点击逛逛我们的精选数字产品馆，涵盖测评、互动剧情与效率小工具。',
    ctaLabel: '前往产品展示馆',
    ctaUrl: '',
    copyLabel: '',
    copyText: '',
  }
}

function defaultGlobalSettings() {
  return {
    defaultEnabled: true,
    announcement: emptyAnnouncement(true),
    shopTitle: '数字产品展示馆',
    shopSubtitle: '精心打磨的互动测试、分支剧情与轻量小工具，买后即开即用。',
    contactLabel: '小红书 / 微信咨询',
    contactValue: '',
    defaultBuyUrl: '',
  }
}

function defaultProductConfig() {
  return {
    announcementMode: 'inherit',
    announcement: emptyAnnouncement(false),
    overrides: {},
    shop: {
      listed: false,
      price: '0.99',
      originalPrice: '',
      badge: '精选',
      buyUrl: '',
      buyLabel: '点击购买卡密',
      order: 100,
      pointsCost: 1,
    },
  }
}

function str(value, max = 600) {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

function safeUrl(raw) {
  const value = str(raw, 1000)
  if (!value) return ''
  try {
    const parsed = new URL(value)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return ''
    return parsed.toString()
  } catch {
    return ''
  }
}

function sanitizeAnnouncement(input, fallbackEnabled = false) {
  const src = input && typeof input === 'object' ? input : {}
  return {
    enabled: typeof src.enabled === 'boolean' ? src.enabled : fallbackEnabled,
    badge: str(src.badge, 40),
    title: str(src.title, 120),
    body: str(src.body, 500),
    ctaLabel: str(src.ctaLabel, 40),
    ctaUrl: safeUrl(src.ctaUrl),
    copyLabel: str(src.copyLabel, 40),
    copyText: str(src.copyText, 200),
  }
}

function sanitizeSettings(input) {
  const src = input && typeof input === 'object' ? input : {}
  const base = defaultGlobalSettings()
  return {
    defaultEnabled: typeof src.defaultEnabled === 'boolean' ? src.defaultEnabled : base.defaultEnabled,
    announcement: sanitizeAnnouncement(src.announcement, true),
    shopTitle: str(src.shopTitle, 80) || base.shopTitle,
    shopSubtitle: str(src.shopSubtitle, 240),
    contactLabel: str(src.contactLabel, 40) || base.contactLabel,
    contactValue: str(src.contactValue, 120),
    defaultBuyUrl: safeUrl(src.defaultBuyUrl),
  }
}

function sanitizeProductConfig(input) {
  const src = input && typeof input === 'object' ? input : {}
  const base = defaultProductConfig()
  const mode = src.announcementMode === 'custom' || src.announcementMode === 'off' ? src.announcementMode : 'inherit'
  const rawOverrides = src.overrides && typeof src.overrides === 'object' ? src.overrides : {}
  const overrides = {}
  for (const key of ['subtitle', 'description', 'resultNote', 'disclaimer', 'brand']) {
    const val = str(rawOverrides[key], 1000)
    if (val) overrides[key] = val
  }
  const rawShop = src.shop && typeof src.shop === 'object' ? src.shop : {}
  const order = Number.isFinite(Number(rawShop.order)) ? Math.max(0, Math.min(9999, Math.round(Number(rawShop.order)))) : base.shop.order
  const pointsCost = Number.isFinite(Number(rawShop.pointsCost)) ? Math.max(1, Math.min(100, Math.round(Number(rawShop.pointsCost)))) : 1
  return {
    announcementMode: mode,
    announcement: sanitizeAnnouncement(src.announcement, false),
    overrides,
    shop: {
      listed: Boolean(rawShop.listed),
      price: str(rawShop.price, 30),
      originalPrice: str(rawShop.originalPrice, 30),
      badge: str(rawShop.badge, 30),
      buyUrl: safeUrl(rawShop.buyUrl),
      buyLabel: str(rawShop.buyLabel, 40) || base.shop.buyLabel,
      order,
      pointsCost,
    },
  }
}

function beijingDay(now = new Date()) {
  const shifted = new Date(now.getTime() + 8 * 3600_000)
  return shifted.toISOString().slice(0, 10)
}

function beijingDaysAgo(days) {
  const now = new Date(Date.now() - days * 86_400_000)
  return beijingDay(now)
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
  res.setHeader('Cache-Control', 'no-store')
}

export function openLiveOps(workspace, options = {}) {
  const { db } = workspace
  const getModels = typeof options.getModels === 'function' ? options.getModels : () => null
  const fetchUpstream = typeof options.fetchUpstream === 'function' ? options.fetchUpstream : fetch
  const verifyScreenshot = typeof options.verifyScreenshot === 'function'
    ? options.verifyScreenshot
    : (dataUrl) => recognizeXhsOrderScreenshot(dataUrl, getModels(), fetchUpstream)
  db.exec(`
    CREATE TABLE IF NOT EXISTS live_events_daily (
      product_id TEXT NOT NULL,
      day TEXT NOT NULL,
      open_pv INTEGER NOT NULL DEFAULT 0,
      complete_pv INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY(product_id, day)
    );
    CREATE TABLE IF NOT EXISTS live_visitors_daily (
      product_id TEXT NOT NULL,
      day TEXT NOT NULL,
      event_type TEXT NOT NULL,
      visitor_hash TEXT NOT NULL,
      PRIMARY KEY(product_id, day, event_type, visitor_hash)
    );
    CREATE TABLE IF NOT EXISTS live_kv (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS live_starts_daily (
      product_id TEXT NOT NULL,
      day TEXT NOT NULL,
      start_pv INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY(product_id, day)
    );
    CREATE TABLE IF NOT EXISTS live_results_daily (
      product_id TEXT NOT NULL,
      day TEXT NOT NULL,
      result_id TEXT NOT NULL,
      cnt INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY(product_id, day, result_id)
    );
    CREATE TABLE IF NOT EXISTS live_card_keys (
      code TEXT PRIMARY KEY,
      total_points INTEGER NOT NULL DEFAULT 1,
      remaining_points INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'active',
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      last_used_at TEXT
    );
    CREATE TABLE IF NOT EXISTS live_card_redemptions (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL,
      product_id TEXT NOT NULL,
      product_name TEXT NOT NULL,
      points_cost INTEGER NOT NULL DEFAULT 1,
      redeemed_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_live_card_redemptions_code ON live_card_redemptions(code);
    CREATE TABLE IF NOT EXISTS live_shop_thumbs (
      hash TEXT PRIMARY KEY,
      mime TEXT NOT NULL,
      bytes BLOB NOT NULL
    );
    CREATE TABLE IF NOT EXISTS shop_users (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      nickname TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      points INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS shop_user_sessions (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS shop_user_products (
      user_id TEXT NOT NULL,
      product_id TEXT NOT NULL,
      acquired_at TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'code',
      code TEXT NOT NULL DEFAULT '',
      PRIMARY KEY(user_id, product_id)
    );
    CREATE TABLE IF NOT EXISTS shop_product_codes (
      code TEXT PRIMARY KEY,
      product_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      redeemed_by TEXT,
      redeemed_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_shop_product_codes_product ON shop_product_codes(product_id);
    CREATE TABLE IF NOT EXISTS shop_share_links (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      product_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      first_clicked_at TEXT,
      expires_at TEXT,
      revoked INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_shop_share_links_user_prod ON shop_share_links(user_id, product_id);
    CREATE TABLE IF NOT EXISTS live_product_html (
      product_id TEXT PRIMARY KEY,
      filename TEXT NOT NULL,
      html TEXT NOT NULL,
      bytes INTEGER NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS shop_xhs_orders (
      order_no TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      username TEXT NOT NULL,
      product_id TEXT NOT NULL,
      product_name TEXT NOT NULL,
      ocr_order_no TEXT NOT NULL,
      ocr_status TEXT NOT NULL,
      ocr_status_text TEXT NOT NULL DEFAULT '',
      ocr_summary TEXT NOT NULL DEFAULT '',
      screenshot TEXT NOT NULL,
      review_status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT NOT NULL,
      reviewed_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_shop_xhs_orders_created ON shop_xhs_orders(created_at DESC);
    CREATE TABLE IF NOT EXISTS live_product_serials (
      product_id TEXT PRIMARY KEY,
      serial INTEGER UNIQUE NOT NULL
    );
  `)

  try { db.exec('ALTER TABLE shop_users ADD COLUMN points INTEGER NOT NULL DEFAULT 0') } catch { /* already exists */ }
  const listProductSerials = db.prepare('SELECT product_id, serial FROM live_product_serials')
  const maxProductSerial = db.prepare('SELECT coalesce(max(serial), 0) AS max_serial FROM live_product_serials')
  const insertProductSerial = db.prepare('INSERT OR IGNORE INTO live_product_serials(product_id, serial) VALUES(?, ?)')
  const listAllShopUsers = db.prepare('SELECT id, username, nickname, points, created_at FROM shop_users ORDER BY created_at DESC LIMIT 1000')
  const listAllUserProducts = db.prepare('SELECT user_id, product_id, acquired_at, source FROM shop_user_products ORDER BY acquired_at DESC')

  function formatProductCode(serial) {
    return `P${String(serial).padStart(3, '0')}`
  }

  function ensureProductCodes(orderedProductIds) {
    const existing = new Map(listProductSerials.all().map(r => [r.product_id, r.serial]))
    const missing = orderedProductIds.filter(id => id && !existing.has(id))
    if (missing.length) {
      let next = Number(maxProductSerial.get()?.max_serial || 0)
      db.exec('BEGIN IMMEDIATE')
      try {
        for (const id of missing) {
          next += 1
          insertProductSerial.run(id, next)
          existing.set(id, next)
        }
        db.exec('COMMIT')
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    }
    const out = {}
    for (const [id, serial] of existing.entries()) out[id] = formatProductCode(serial)
    return out
  }

  function getAllProductCodes() {
    const allProducts = typeof workspace.listProductsForShop === 'function' ? workspace.listProductsForShop() : []
    const ordered = allProducts
      .slice()
      .sort((a, b) => String(a.updatedAt || '').localeCompare(String(b.updatedAt || '')))
      .map(p => p.id)
    return ensureProductCodes(ordered)
  }

  const insertXhsOrder = db.prepare(`
    INSERT INTO shop_xhs_orders(order_no, user_id, username, product_id, product_name, ocr_order_no, ocr_status, ocr_status_text, ocr_summary, screenshot, review_status, created_at)
    VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)
  `)
  const getXhsOrder = db.prepare('SELECT order_no, user_id, username, product_id, product_name, ocr_order_no, ocr_status, ocr_status_text, ocr_summary, review_status, created_at, reviewed_at FROM shop_xhs_orders WHERE order_no = ?')
  const getXhsOrderScreenshot = db.prepare('SELECT screenshot FROM shop_xhs_orders WHERE order_no = ?')
  const listXhsOrders = db.prepare('SELECT order_no, user_id, username, product_id, product_name, ocr_order_no, ocr_status, ocr_status_text, ocr_summary, review_status, created_at, reviewed_at FROM shop_xhs_orders ORDER BY created_at DESC LIMIT 500')
  const updateXhsOrderReview = db.prepare('UPDATE shop_xhs_orders SET review_status = ?, reviewed_at = ? WHERE order_no = ?')
  const revokeUserProduct = db.prepare('DELETE FROM shop_user_products WHERE user_id = ? AND product_id = ?')

  try { db.exec('ALTER TABLE shop_users ADD COLUMN points INTEGER NOT NULL DEFAULT 0') } catch { /* already exists */ }
  const insertShopUser = db.prepare('INSERT INTO shop_users(id, username, nickname, password_hash, password_salt, points, created_at) VALUES(?, ?, ?, ?, ?, 0, ?)')
  const getShopUserByName = db.prepare('SELECT id, username, nickname, password_hash, password_salt, points, created_at FROM shop_users WHERE username = ?')
  const getShopUserById = db.prepare('SELECT id, username, nickname, points, created_at FROM shop_users WHERE id = ?')
  const addUserPoints = db.prepare('UPDATE shop_users SET points = points + ? WHERE id = ?')
  const deductUserPoints = db.prepare('UPDATE shop_users SET points = points - ? WHERE id = ? AND points >= ?')
  const insertShopSession = db.prepare('INSERT INTO shop_user_sessions(token, user_id, expires_at, created_at) VALUES(?, ?, ?, ?)')
  const getShopSession = db.prepare('SELECT token, user_id, expires_at FROM shop_user_sessions WHERE token = ?')
  const deleteShopSession = db.prepare('DELETE FROM shop_user_sessions WHERE token = ?')
  const pruneShopSessions = db.prepare('DELETE FROM shop_user_sessions WHERE expires_at < ?')

  const grantUserProduct = db.prepare('INSERT OR IGNORE INTO shop_user_products(user_id, product_id, acquired_at, source, code) VALUES(?, ?, ?, ?, ?)')
  const hasUserProduct = db.prepare('SELECT product_id, acquired_at FROM shop_user_products WHERE user_id = ? AND product_id = ?')
  const listUserProducts = db.prepare('SELECT product_id, acquired_at, source FROM shop_user_products WHERE user_id = ? ORDER BY acquired_at DESC')

  const insertProductCode = db.prepare('INSERT INTO shop_product_codes(code, product_id, status, note, created_at) VALUES(?, ?, ?, ?, ?)')
  const getProductCode = db.prepare('SELECT code, product_id, status, note, created_at, redeemed_by, redeemed_at FROM shop_product_codes WHERE code = ?')
  const findClaimCodeByNote = db.prepare('SELECT code, product_id, status FROM shop_product_codes WHERE product_id = ? AND note = ? LIMIT 1')
  const markProductCodeUsed = db.prepare("UPDATE shop_product_codes SET status = 'used', redeemed_by = ?, redeemed_at = ? WHERE code = ?")
  const revokeProductCode = db.prepare("UPDATE shop_product_codes SET status = 'revoked' WHERE code = ?")
  const deleteProductCode = db.prepare('DELETE FROM shop_product_codes WHERE code = ?')
  const listProductCodes = db.prepare('SELECT code, product_id, status, note, created_at, redeemed_by, redeemed_at FROM shop_product_codes ORDER BY created_at DESC LIMIT 1000')

  const insertShareLink = db.prepare('INSERT INTO shop_share_links(token, user_id, product_id, created_at, first_clicked_at, expires_at, revoked) VALUES(?, ?, ?, ?, NULL, NULL, 0)')
  const getShareLink = db.prepare('SELECT token, user_id, product_id, created_at, first_clicked_at, expires_at, revoked FROM shop_share_links WHERE token = ?')
  const listUserShareLinks = db.prepare('SELECT token, product_id, created_at, first_clicked_at, expires_at, revoked FROM shop_share_links WHERE user_id = ? AND revoked = 0 ORDER BY created_at DESC')
  const activateShareLink = db.prepare('UPDATE shop_share_links SET first_clicked_at = ?, expires_at = ? WHERE token = ? AND first_clicked_at IS NULL')
  const revokeUserProductShares = db.prepare('UPDATE shop_share_links SET revoked = 1 WHERE user_id = ? AND product_id = ?')

  const upsertProductHtml = db.prepare('INSERT OR REPLACE INTO live_product_html(product_id, filename, html, bytes, updated_at) VALUES(?, ?, ?, ?, ?)')
  const getUploadedProductHtml = db.prepare('SELECT filename, html, bytes, updated_at FROM live_product_html WHERE product_id = ?')
  const listUploadedProductHtmlMeta = db.prepare('SELECT product_id, filename, bytes, updated_at FROM live_product_html')

  function getLatestProductHtml(productId) {
    const uploaded = getUploadedProductHtml.get(productId)
    const released = typeof workspace.getLatestReleaseHtml === 'function' ? workspace.getLatestReleaseHtml(productId) : null
    if (uploaded?.html && released?.html) {
      if (String(uploaded.updated_at || '') >= String(released.updatedAt || '')) {
        return { filename: uploaded.filename, html: uploaded.html, updatedAt: uploaded.updated_at, source: 'upload' }
      }
      return { filename: released.filename, html: released.html, updatedAt: released.updatedAt || '', source: 'release' }
    }
    if (uploaded?.html) return { filename: uploaded.filename, html: uploaded.html, updatedAt: uploaded.updated_at, source: 'upload' }
    if (released?.html) return { filename: released.filename, html: released.html, updatedAt: released.updatedAt || '', source: 'release' }
    return null
  }

  function listAllDeliverableIds() {
    const fromReleases = typeof workspace.listDeliverableProductIds === 'function' ? workspace.listDeliverableProductIds() : []
    const fromUploads = listUploadedProductHtmlMeta.all().map(r => r.product_id)
    return [...new Set([...fromReleases, ...fromUploads])]
  }

  function getShopUser(req) {
    const cookies = parseCookies(req)
    const token = cookies[SHOP_USER_COOKIE]
    if (!token) return null
    const sess = getShopSession.get(token)
    if (!sess || sess.expires_at < Date.now()) return null
    const user = getShopUserById.get(sess.user_id)
    if (!user) return null
    return { ...user, sessionToken: token }
  }

  function buildUserLibrary(userId) {
    const owned = listUserProducts.all(userId)
    const shares = listUserShareLinks.all(userId)
    const nowMs = Date.now()
    const shareByProduct = new Map()
    for (const s of shares) {
      if (shareByProduct.has(s.product_id)) continue
      if (s.expires_at && Date.parse(s.expires_at) <= nowMs) continue
      shareByProduct.set(s.product_id, s)
    }
    return owned.map(row => {
      const share = shareByProduct.get(row.product_id)
      return {
        productId: row.product_id,
        acquiredAt: row.acquired_at,
        source: row.source,
        playUrl: `/play/${encodeURIComponent(row.product_id)}`,
        shareToken: share?.token || '',
        shareFirstClickedAt: share?.first_clicked_at || '',
        shareExpiresAt: share?.expires_at || '',
      }
    })
  }

  function createUniqueProductCode(productId, prefix, note, nowIso) {
    for (let i = 0; i < 30; i++) {
      const code = generateCardCode(prefix)
      if (getProductCode.get(code) || getCardKey.get(code)) continue
      insertProductCode.run(code, productId, 'active', note, nowIso)
      return code
    }
    throw new Error('生成校验码失败，请重试。')
  }

  const getShopThumb = db.prepare('SELECT mime, bytes FROM live_shop_thumbs WHERE hash = ?')
  const putShopThumb = db.prepare('INSERT OR REPLACE INTO live_shop_thumbs(hash, mime, bytes) VALUES(?, ?, ?)')
  const thumbMemCache = new Map()
  const thumbInFlight = new Map()
  const maxThumbMemEntries = 32

  function cacheThumbInMem(hash, value) {
    if (thumbMemCache.has(hash)) thumbMemCache.delete(hash)
    thumbMemCache.set(hash, value)
    if (thumbMemCache.size > maxThumbMemEntries) {
      const oldest = thumbMemCache.keys().next().value
      if (oldest) thumbMemCache.delete(oldest)
    }
  }

  async function resolveShopImage(productId, kind, hash) {
    const cached = thumbMemCache.get(hash)
    if (cached) return cached
    const row = getShopThumb.get(hash)
    if (row && row.bytes) {
      const hit = { mime: row.mime, bytes: Buffer.from(row.bytes) }
      cacheThumbInMem(hash, hit)
      return hit
    }
    let pending = thumbInFlight.get(hash)
    if (!pending) {
      pending = (async () => {
        const raw = typeof workspace.getShopProductImage === 'function' ? workspace.getShopProductImage(productId, kind) : ''
        const m = raw ? dataImageRe.exec(raw) : null
        if (!m) return null
        const mime = m[1].toLowerCase()
        const rawBytes = Buffer.from(m[2], 'base64')
        let result
        if (rawBytes.length <= 45_000 || mime === 'image/gif') {
          result = { mime, bytes: rawBytes }
        } else {
          const compressed = await compressShopImage(rawBytes)
          result = compressed ?? { mime, bytes: rawBytes }
        }
        try { putShopThumb.run(hash, result.mime, result.bytes) } catch {}
        cacheThumbInMem(hash, result)
        return result
      })().finally(() => thumbInFlight.delete(hash))
      thumbInFlight.set(hash, pending)
    }
    return pending
  }

  const insertCardKey = db.prepare(`
    INSERT INTO live_card_keys(code, total_points, remaining_points, status, note, created_at)
    VALUES(?, ?, ?, 'active', ?, ?)
  `)
  const getCardKey = db.prepare('SELECT code, total_points, remaining_points, status, note, created_at, last_used_at FROM live_card_keys WHERE code = ?')
  const listCardKeys = db.prepare('SELECT code, total_points, remaining_points, status, note, created_at, last_used_at FROM live_card_keys ORDER BY created_at DESC LIMIT 1000')
  const deductCardKey = db.prepare('UPDATE live_card_keys SET remaining_points = ?, status = ?, last_used_at = ? WHERE code = ?')
  const revokeCardKey = db.prepare("UPDATE live_card_keys SET status = 'revoked' WHERE code = ?")
  const deleteCardKey = db.prepare('DELETE FROM live_card_keys WHERE code = ?')
  const findRedemption = db.prepare('SELECT id FROM live_card_redemptions WHERE code = ? AND product_id = ? LIMIT 1')
  const insertRedemption = db.prepare(`
    INSERT INTO live_card_redemptions(id, code, product_id, product_name, points_cost, redeemed_at)
    VALUES(?, ?, ?, ?, ?, ?)
  `)
  const listRedemptions = db.prepare('SELECT id, code, product_id, product_name, points_cost, redeemed_at FROM live_card_redemptions ORDER BY redeemed_at DESC LIMIT 300')

  const getKv = db.prepare('SELECT value FROM live_kv WHERE key = ?')
  const setKv = db.prepare('INSERT INTO live_kv(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
  const incOpenPv = db.prepare(`
    INSERT INTO live_events_daily(product_id, day, open_pv, complete_pv) VALUES(?, ?, 1, 0)
    ON CONFLICT(product_id, day) DO UPDATE SET open_pv = open_pv + 1
  `)
  const incStartPv = db.prepare(`
    INSERT INTO live_starts_daily(product_id, day, start_pv) VALUES(?, ?, 1)
    ON CONFLICT(product_id, day) DO UPDATE SET start_pv = start_pv + 1
  `)
  const incCompletePv = db.prepare(`
    INSERT INTO live_events_daily(product_id, day, open_pv, complete_pv) VALUES(?, ?, 0, 1)
    ON CONFLICT(product_id, day) DO UPDATE SET complete_pv = complete_pv + 1
  `)
  const incResult = db.prepare(`
    INSERT INTO live_results_daily(product_id, day, result_id, cnt) VALUES(?, ?, ?, 1)
    ON CONFLICT(product_id, day, result_id) DO UPDATE SET cnt = cnt + 1
  `)
  const insertVisitor = db.prepare(`
    INSERT OR IGNORE INTO live_visitors_daily(product_id, day, event_type, visitor_hash) VALUES(?, ?, ?, ?)
  `)
  const pvRows = db.prepare('SELECT product_id, day, open_pv, complete_pv FROM live_events_daily')
  const uvRows = db.prepare('SELECT product_id, day, event_type, count(*) AS cnt FROM live_visitors_daily GROUP BY product_id, day, event_type')

  const hits = new Map()
  function allowRate(req) {
    const ip = req.headers['x-forwarded-for']?.toString().split(',')[0].trim() || req.socket?.remoteAddress || 'local'
    const now = Date.now()
    const bucket = hits.get(ip)
    if (!bucket || now - bucket.start > rateWindowMs) {
      hits.set(ip, { start: now, count: 1 })
      if (hits.size > 4000) {
        for (const [key, entry] of hits) if (now - entry.start > rateWindowMs) hits.delete(key)
      }
      return true
    }
    if (bucket.count >= rateLimitMax) return false
    bucket.count += 1
    return true
  }

  function readSettings() {
    const row = getKv.get('settings')
    if (!row) return defaultGlobalSettings()
    try { return sanitizeSettings(JSON.parse(row.value)) }
    catch { return defaultGlobalSettings() }
  }

  function readConfigs() {
    const row = getKv.get('products')
    if (!row) return {}
    try {
      const parsed = JSON.parse(row.value)
      if (!parsed || typeof parsed !== 'object') return {}
      return Object.fromEntries(Object.entries(parsed).map(([id, cfg]) => [id, sanitizeProductConfig(cfg)]))
    } catch {
      return {}
    }
  }

  function buildStats() {
    const today = beijingDay()
    const weekStart = beijingDaysAgo(6)
    const zero = () => ({ openPv: 0, openUv: 0, completePv: 0, completeUv: 0 })
    const result = {}
    const ensure = (id) => (result[id] ??= { today: zero(), last7d: zero(), total: zero() })

    for (const row of pvRows.all()) {
      const entry = ensure(row.product_id)
      entry.total.openPv += row.open_pv
      entry.total.completePv += row.complete_pv
      if (row.day >= weekStart) {
        entry.last7d.openPv += row.open_pv
        entry.last7d.completePv += row.complete_pv
      }
      if (row.day === today) {
        entry.today.openPv += row.open_pv
        entry.today.completePv += row.complete_pv
      }
    }
    for (const row of uvRows.all()) {
      const entry = ensure(row.product_id)
      if (row.event_type !== 'open' && row.event_type !== 'complete') continue
      const field = row.event_type === 'complete' ? 'completeUv' : 'openUv'
      entry.total[field] += row.cnt
      if (row.day >= weekStart) entry.last7d[field] += row.cnt
      if (row.day === today) entry.today[field] += row.cnt
    }
    return result
  }

  let liveKvVersion = 1
  let shopCache = null
  const dataImageRe = /^data:(image\/(?:png|jpeg|webp|gif|avif));base64,([a-z0-9+/]+={0,2})$/i

  function getShopSnapshot() {
    const wsKey = typeof workspace.shopCacheKey === 'function' ? workspace.shopCacheKey() : String(Date.now())
    const cacheKey = `${wsKey}:${liveKvVersion}`
    if (shopCache && shopCache.key === cacheKey) return shopCache

    try {
      const persisted = getKv.get('shop_snapshot_v4')?.value
      if (persisted) {
        const parsed = JSON.parse(persisted)
        if (parsed && parsed.key === cacheKey && typeof parsed.json === 'string' && typeof parsed.etag === 'string' && parsed.imageHashes) {
          shopCache = parsed
          return shopCache
        }
      }
    } catch { /* rebuild snapshot */ }

    const settings = readSettings()
    const configs = readConfigs()
    const listedIds = Object.entries(configs).filter(([, cfg]) => cfg.shop.listed).map(([id]) => id)
    const imageHashes = {}
    const shopProducts = workspace.listProductsForShop(listedIds)
    const codeMap = ensureProductCodes(
      shopProducts.slice().sort((a, b) => String(a.updatedAt || '').localeCompare(String(b.updatedAt || ''))).map(p => p.id),
    )

    const registerImage = (productId, kind, raw) => {
      if (!raw) return { url: '', hash: '' }
      const m = dataImageRe.exec(raw)
      if (!m) return { url: raw, hash: raw }
      const hash = createHash('sha256').update(Buffer.from(m[2], 'base64')).digest('hex').slice(0, 12)
      imageHashes[`${productId}:${kind}`] = hash
      return { url: `/api/public/shop/image/${encodeURIComponent(productId)}/${kind}?v=${hash}-j1`, hash }
    }

    const items = shopProducts
      .map(product => {
        const cfg = configs[product.id] ?? defaultProductConfig()
        if (!cfg.shop.listed) return null
        const overrides = cfg.overrides ?? {}
        const seen = new Set()
        const gallery = []
        const pushSlide = (kind, raw) => {
          const reg = registerImage(product.id, kind, raw)
          if (!reg.url || seen.has(reg.hash)) return ''
          seen.add(reg.hash)
          gallery.push(reg.url)
          return reg.url
        }
        const coverUrl = pushSlide('cover', product.cover)
        const previewUrl = pushSlide('preview', product.preview) || (product.preview ? coverUrl : '')
        if (Array.isArray(product.assets)) {
          for (const asset of product.assets) {
            pushSlide(`asset-${asset.index}`, asset.data)
          }
        }
        return {
          id: product.id,
          productCode: codeMap[product.id] || '',
          engineId: product.engineId,
          updatedAt: product.updatedAt || '',
          name: product.name,
          subtitle: overrides.subtitle || product.subtitle,
          description: overrides.description || product.description,
          cover: coverUrl,
          preview: previewUrl,
          gallery,
          selling: product.selling || '',
          scenarios: product.scenarios || '',
          instructions: product.instructions || '',
          delivery: product.delivery || '',
          notices: product.notices || '',
          faq: product.faq || '',
          price: cfg.shop.price,
          originalPrice: cfg.shop.originalPrice,
          badge: cfg.shop.badge,
          buyUrl: cfg.shop.buyUrl || settings.defaultBuyUrl || '',
          buyLabel: cfg.shop.buyLabel || '点击购买卡密',
          order: cfg.shop.order,
          pointsCost: cfg.shop.pointsCost ?? 1,
        }
      })
      .filter(Boolean)
      .sort((a, b) => (a.order - b.order) || String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))

    const json = JSON.stringify({
      shopTitle: settings.shopTitle,
      shopSubtitle: settings.shopSubtitle,
      contactLabel: settings.contactLabel,
      contactValue: settings.contactValue,
      defaultBuyUrl: settings.defaultBuyUrl || '',
      items,
    })
    const etag = `"shop-${createHash('sha256').update(json).digest('hex').slice(0, 16)}"`
    shopCache = { key: cacheKey, json, etag, imageHashes }
    try { setKv.run('shop_snapshot_v4', JSON.stringify(shopCache)) } catch {}
    return shopCache
  }

  return {
    handlePlay(req, res, productId, isAdminSignedIn = false) {
      res.setHeader('Cache-Control', 'private, no-store')
      const cleanId = str(productId, 120)
      if (!cleanId) {
        res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' })
        return res.end(renderGatePage({ title: '产品不存在', message: '未找到对应的数字产品，请返回展示馆查看。' }))
      }
      const user = getShopUser(req)
      const owned = Boolean(isAdminSignedIn || (user && hasUserProduct.get(user.id, cleanId)))
      if (!owned) {
        const shopHref = `/shop?product=${encodeURIComponent(cleanId)}`
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        return res.end(renderGatePage({
          title: user ? '尚未解锁该产品' : '请先登录并激活产品',
          message: user
            ? '您的账号暂未拥有该产品，请在展示馆获取校验码或使用点数卡密激活后即可在线体验。'
            : '请先登录您的展示馆账号并提交产品校验码，激活后即可随时在线畅玩并分享给朋友。',
          ctaLabel: '前往获取 / 激活产品',
          ctaHref: shopHref,
        }))
      }
      const artifact = getLatestProductHtml(cleanId)
      if (!artifact || !artifact.html) {
        res.writeHead(503, { 'Content-Type': 'text/html; charset=utf-8' })
        return res.end(renderGatePage({
          title: '产品文件暂未就绪',
          message: '管理员尚未上传该产品的最新买家 HTML，请稍后再试或联系小红书「怪有用」。',
          ctaLabel: '返回展示馆',
          ctaHref: '/shop',
        }))
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      return res.end(artifact.html)
    },

    handleShare(req, res, token) {
      res.setHeader('Cache-Control', 'private, no-store')
      const cleanToken = str(token, 80)
      const link = cleanToken ? getShareLink.get(cleanToken) : null
      if (!link || link.revoked) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        return res.end(renderGatePage({
          badge: '好友分享',
          title: '免费名额已用完，点此获取自己的',
          message: '该分享链接已失效或已过期，前往数字产品展示馆即可获取属于自己的专属版本，永久在线畅玩。',
          ctaLabel: '点此获取自己的',
          ctaHref: '/shop',
        }))
      }
      const nowMs = Date.now()
      let expiresAt = link.expires_at
      if (!link.first_clicked_at) {
        const nowIso = new Date(nowMs).toISOString()
        expiresAt = new Date(nowMs + SHARE_TTL_MS).toISOString()
        try { activateShareLink.run(nowIso, expiresAt, link.token) } catch {}
      }
      if (expiresAt && nowMs > Date.parse(expiresAt)) {
        const shopHref = `/shop?product=${encodeURIComponent(link.product_id)}`
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        return res.end(renderGatePage({
          badge: '好友分享已过期',
          title: '免费名额已用完，点此获取自己的',
          message: '好友分享体验链接自首次打开起仅 3 天内有效，当前已超过有效期。前往展示馆即可获取自己的专属版本。',
          ctaLabel: '点此获取自己的',
          ctaHref: shopHref,
        }))
      }
      const artifact = getLatestProductHtml(link.product_id)
      if (!artifact || !artifact.html) {
        res.writeHead(503, { 'Content-Type': 'text/html; charset=utf-8' })
        return res.end(renderGatePage({
          title: '产品文件暂未就绪',
          message: '该产品暂未上传最新线上文件，请稍后再试。',
          ctaLabel: '前往展示馆',
          ctaHref: `/shop?product=${encodeURIComponent(link.product_id)}`,
        }))
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      return res.end(artifact.html)
    },

    async handlePublic(req, res, pathname) {
      setCors(res)
      if (req.method === 'OPTIONS') {
        res.writeHead(204)
        return res.end()
      }
      if (!allowRate(req)) return sendJson(res, 429, { error: '请求过于频繁，请稍后再试。' })

      if (pathname === '/api/public/shop/auth/me' && req.method === 'GET') {
        const user = getShopUser(req)
        if (!user) return sendJson(res, 200, { user: null, products: [] })
        return sendJson(res, 200, {
          user: { id: user.id, username: user.username, nickname: user.nickname, points: Number(user.points || 0) },
          products: buildUserLibrary(user.id),
        })
      }

      if (pathname === '/api/public/shop/auth/register' && req.method === 'POST') {
        let body
        try { body = await readRequest(req, maxBodyBytes) }
        catch { return sendJson(res, 400, { error: '请求格式无效。' }) }
        const username = str(body?.username, 32)
        const password = typeof body?.password === 'string' ? body.password : ''
        const nickname = str(body?.nickname, 32) || username
        if (!username || username.length < 2) return sendJson(res, 400, { error: '账号至少需要 2 个字符（可填昵称、英文或数字）。' })
        if (!password || password.length < 4 || password.length > 64) return sendJson(res, 400, { error: '密码长度需在 4–64 位之间。' })
        if (getShopUserByName.get(username)) return sendJson(res, 409, { error: '该账号已存在，请直接登录或换一个账号名。' })

        const nowIso = new Date().toISOString()
        const userId = randomUUID()
        const salt = randomBytes(16).toString('hex')
        const passHash = hashShopPassword(password, salt)
        const token = randomBytes(24).toString('base64url')
        const expiresAt = Date.now() + SHOP_SESSION_TTL_MS
        db.exec('BEGIN IMMEDIATE')
        try {
          insertShopUser.run(userId, username, nickname, passHash, salt, nowIso)
          pruneShopSessions.run(Date.now())
          insertShopSession.run(token, userId, expiresAt, nowIso)
          db.exec('COMMIT')
        } catch (error) {
          db.exec('ROLLBACK')
          throw error
        }
        setShopUserCookie(res, token, req)
        return sendJson(res, 200, {
          user: { id: userId, username, nickname, points: 0 },
          products: [],
        })
      }

      if (pathname === '/api/public/shop/auth/login' && req.method === 'POST') {
        let body
        try { body = await readRequest(req, maxBodyBytes) }
        catch { return sendJson(res, 400, { error: '请求格式无效。' }) }
        const username = str(body?.username, 32)
        const password = typeof body?.password === 'string' ? body.password : ''
        if (!username || !password) return sendJson(res, 400, { error: '请输入账号和密码。' })
        const user = getShopUserByName.get(username)
        if (!user || !verifyShopPassword(password, user.password_salt, user.password_hash)) {
          return sendJson(res, 401, { error: '账号或密码错误，请检查后重试。' })
        }
        const nowIso = new Date().toISOString()
        const token = randomBytes(24).toString('base64url')
        const expiresAt = Date.now() + SHOP_SESSION_TTL_MS
        pruneShopSessions.run(Date.now())
        insertShopSession.run(token, user.id, expiresAt, nowIso)
        setShopUserCookie(res, token, req)
        return sendJson(res, 200, {
          user: { id: user.id, username: user.username, nickname: user.nickname, points: Number(user.points || 0) },
          products: buildUserLibrary(user.id),
        })
      }

      if (pathname === '/api/public/shop/auth/logout' && req.method === 'POST') {
        const cookies = parseCookies(req)
        if (cookies[SHOP_USER_COOKIE]) deleteShopSession.run(cookies[SHOP_USER_COOKIE])
        clearShopUserCookie(res, req)
        return sendJson(res, 200, { ok: true })
      }

      if (pathname === '/api/public/shop/topup' && req.method === 'POST') {
        const user = getShopUser(req)
        if (!user) return sendJson(res, 401, { error: '请先登录后再充值点数。' })
        let body
        try { body = await readRequest(req, maxBodyBytes) }
        catch { return sendJson(res, 400, { error: '请求格式无效。' }) }
        const code = normalizeCardCode(body?.code)
        if (!code || code.length < 6) return sendJson(res, 400, { error: '请输入有效的通用点数卡密。' })

        db.exec('BEGIN IMMEDIATE')
        try {
          const card = getCardKey.get(code)
          if (!card) {
            db.exec('ROLLBACK')
            return sendJson(res, 404, { error: '卡密不存在，请检查是否输入有误。' })
          }
          if (card.status === 'revoked') {
            db.exec('ROLLBACK')
            return sendJson(res, 403, { error: '该卡密已作废。' })
          }
          if (card.remaining_points <= 0) {
            db.exec('ROLLBACK')
            return sendJson(res, 400, { error: '该卡密点数已用完，无法重复充值。' })
          }
          const added = Number(card.remaining_points)
          const nowIso = new Date().toISOString()
          deductCardKey.run(0, 'used', nowIso, code)
          addUserPoints.run(added, user.id)
          insertRedemption.run(randomUUID(), code, '__topup__', `充值到账号 @${user.username}`, added, nowIso)
          const updated = getShopUserById.get(user.id)
          db.exec('COMMIT')
          return sendJson(res, 200, {
            ok: true,
            addedPoints: added,
            points: Number(updated?.points || 0),
          })
        } catch (error) {
          db.exec('ROLLBACK')
          throw error
        }
      }

      if (pathname === '/api/public/shop/unlock-with-points' && req.method === 'POST') {
        const user = getShopUser(req)
        if (!user) return sendJson(res, 401, { error: '请先登录后再使用账号点数余额支付。' })
        let body
        try { body = await readRequest(req, maxBodyBytes) }
        catch { return sendJson(res, 400, { error: '请求格式无效。' }) }
        const productId = str(body?.productId, 120)
        if (!productId) return sendJson(res, 400, { error: '请选择要开通的产品。' })

        const configs = readConfigs()
        const cfg = configs[productId]
        if (!cfg?.shop?.listed) return sendJson(res, 404, { error: '该商品暂未上架。' })
        const cost = cfg.shop.pointsCost ?? 1

        const artifact = getLatestProductHtml(productId)
        if (!artifact || !artifact.html) {
          return sendJson(res, 503, { error: '该商品暂未上传可在线体验的文件，请联系小红书「怪有用」（本次未扣点）。' })
        }

        db.exec('BEGIN IMMEDIATE')
        try {
          if (hasUserProduct.get(user.id, productId)) {
            const cur = getShopUserById.get(user.id)
            db.exec('COMMIT')
            return sendJson(res, 200, {
              ok: true,
              alreadyOwned: true,
              productId,
              playUrl: `/play/${encodeURIComponent(productId)}`,
              points: Number(cur?.points || 0),
              products: buildUserLibrary(user.id),
            })
          }
          const cur = getShopUserById.get(user.id)
          const balance = Number(cur?.points || 0)
          if (balance < cost) {
            db.exec('ROLLBACK')
            return sendJson(res, 400, {
              error: `账号点数余额不足（当前 ${balance} 点，本产品需 ${cost} 点），请先前往用户中心充值点数。`,
            })
          }
          const resDeduct = deductUserPoints.run(cost, user.id, cost)
          if (!resDeduct.changes) {
            db.exec('ROLLBACK')
            return sendJson(res, 400, { error: '点数余额不足，请刷新后重试。' })
          }
          const nowIso = new Date().toISOString()
          grantUserProduct.run(user.id, productId, nowIso, 'balance', `-${cost}pt`)
          const updated = getShopUserById.get(user.id)
          db.exec('COMMIT')
          return sendJson(res, 200, {
            ok: true,
            cost,
            productId,
            playUrl: `/play/${encodeURIComponent(productId)}`,
            points: Number(updated?.points || 0),
            products: buildUserLibrary(user.id),
          })
        } catch (error) {
          db.exec('ROLLBACK')
          throw error
        }
      }

      if (pathname === '/api/public/shop/xhs-verify' && req.method === 'POST') {
        const user = getShopUser(req)
        if (!user) return sendJson(res, 401, { error: '请先登录后再通过小红书订单核销开通。' })
        let body
        try { body = await readRequest(req, maxScreenshotBodyBytes) }
        catch (cause) {
          return sendJson(res, cause?.message === 'request-too-large' ? 413 : 400, { error: '订单截图过大或格式无效，请重新上传。' })
        }
        const productId = str(body?.productId, 120)
        const orderNo = normalizeOrderNo(body?.orderNo)
        const screenshot = typeof body?.screenshot === 'string' ? body.screenshot.trim() : ''
        if (!productId) return sendJson(res, 400, { error: '请选择要开通的产品。' })
        if (!orderNo || orderNo.length < 8) return sendJson(res, 400, { error: '请填写完整的小红书订单编号（至少 8 位）。' })
        if (!dataImageRe.test(screenshot)) return sendJson(res, 400, { error: '请上传有效的订单截图图片（JPG/PNG/WebP）。' })

        const configs = readConfigs()
        const cfg = configs[productId]
        if (!cfg?.shop?.listed) return sendJson(res, 404, { error: '该商品暂未上架。' })

        const artifact = getLatestProductHtml(productId)
        if (!artifact || !artifact.html) {
          return sendJson(res, 503, { error: '该商品暂未上传可在线体验的文件，请联系小红书「怪有用」。' })
        }

        if (hasUserProduct.get(user.id, productId)) {
          return sendJson(res, 200, {
            ok: true,
            alreadyOwned: true,
            productId,
            playUrl: `/play/${encodeURIComponent(productId)}`,
            products: buildUserLibrary(user.id),
          })
        }

        if (getXhsOrder.get(orderNo)) {
          return sendJson(res, 409, { error: '该小红书订单编号已被使用，全站每个订单编号仅可开通一款产品。' })
        }

        let ocr
        try {
          ocr = await verifyScreenshot(screenshot)
        } catch (cause) {
          return sendJson(res, 502, { error: cause instanceof Error ? cause.message : '订单截图识别失败，请稍后重试。' })
        }

        if (!ocr.orderNo) {
          return sendJson(res, 400, { error: '未在截图中识别到订单编号，请截取包含完整「订单编号」的小红书订单详情页。' })
        }
        if (ocr.orderNo !== orderNo) {
          return sendJson(res, 400, {
            error: `您填写的订单编号（${orderNo}）与截图识别结果不一致，请核对订单号或重新上传清晰截图。`,
          })
        }
        if (ocr.status === 'unpaid' || ocr.status === 'cancelled' || ocr.status === 'refunded') {
          const label = ocr.statusText || (ocr.status === 'unpaid' ? '待付款' : ocr.status === 'cancelled' ? '已取消' : '已退款')
          return sendJson(res, 400, { error: `检测到该订单状态为「${label}」，需为已付款有效订单才可开通。` })
        }
        if (ocr.status !== 'paid') {
          return sendJson(res, 400, { error: '未能确认该订单的付款状态，请确保截图同时包含「订单状态」和「订单编号」。' })
        }

        const productInfo = workspace.listProductsForShop([productId])[0]
        const productName = productInfo?.name || artifact.filename.replace(/\.html$/i, '') || productId
        const nowIso = new Date().toISOString()

        db.exec('BEGIN IMMEDIATE')
        try {
          if (getXhsOrder.get(orderNo)) {
            db.exec('ROLLBACK')
            return sendJson(res, 409, { error: '该小红书订单编号已被使用，全站每个订单编号仅可开通一款产品。' })
          }
          insertXhsOrder.run(
            orderNo, user.id, user.username, productId, productName,
            ocr.orderNo, ocr.status, ocr.statusText, ocr.summary, screenshot, nowIso,
          )
          grantUserProduct.run(user.id, productId, nowIso, 'xhs_order', orderNo)
          db.exec('COMMIT')
        } catch (error) {
          db.exec('ROLLBACK')
          throw error
        }

        return sendJson(res, 200, {
          ok: true,
          productId,
          orderNo,
          playUrl: `/play/${encodeURIComponent(productId)}`,
          products: buildUserLibrary(user.id),
        })
      }

      if (pathname === '/api/public/shop/claim' && req.method === 'POST') {
        const user = getShopUser(req)
        if (!user) return sendJson(res, 401, { error: '请先登录后再导入校验码。' })
        let body
        try { body = await readRequest(req, maxBodyBytes) }
        catch { return sendJson(res, 400, { error: '请求格式无效。' }) }
        const code = normalizeCardCode(body?.code)
        if (!code || code.length < 6) return sendJson(res, 400, { error: '请输入有效的校验码。' })

        db.exec('BEGIN IMMEDIATE')
        try {
          const pCode = getProductCode.get(code)
          if (!pCode) {
            db.exec('ROLLBACK')
            return sendJson(res, 404, { error: '校验码不存在，请检查是否输入有误（如果是通用点数卡密，请点击对应商品进行兑换）。' })
          }
          if (pCode.status === 'revoked') {
            db.exec('ROLLBACK')
            return sendJson(res, 403, { error: '该校验码已作废。' })
          }
          const alreadyOwned = Boolean(hasUserProduct.get(user.id, pCode.product_id))
          if (pCode.status === 'used') {
            if (pCode.redeemed_by === user.id || alreadyOwned) {
              db.exec('COMMIT')
              return sendJson(res, 200, {
                ok: true,
                alreadyOwned: true,
                productId: pCode.product_id,
                playUrl: `/play/${encodeURIComponent(pCode.product_id)}`,
                products: buildUserLibrary(user.id),
              })
            }
            db.exec('ROLLBACK')
            return sendJson(res, 409, { error: '该校验码已被其他账号使用。' })
          }
          const nowIso = new Date().toISOString()
          grantUserProduct.run(user.id, pCode.product_id, nowIso, 'code', code)
          markProductCodeUsed.run(user.id, nowIso, code)
          db.exec('COMMIT')
          return sendJson(res, 200, {
            ok: true,
            alreadyOwned,
            productId: pCode.product_id,
            playUrl: `/play/${encodeURIComponent(pCode.product_id)}`,
            products: buildUserLibrary(user.id),
          })
        } catch (error) {
          db.exec('ROLLBACK')
          throw error
        }
      }

      if (pathname === '/api/public/shop/share' && req.method === 'POST') {
        const user = getShopUser(req)
        if (!user) return sendJson(res, 401, { error: '请先登录后再生成分享链接。' })
        let body
        try { body = await readRequest(req, maxBodyBytes) }
        catch { return sendJson(res, 400, { error: '请求格式无效。' }) }
        const productId = str(body?.productId, 120)
        const refresh = Boolean(body?.refresh)
        if (!productId || !hasUserProduct.get(user.id, productId)) {
          return sendJson(res, 403, { error: '您的账号尚未拥有该产品，无法生成分享链接。' })
        }
        const nowMs = Date.now()
        const existingLinks = listUserShareLinks.all(user.id).filter(s => s.product_id === productId)
        const activeLink = !refresh
          ? existingLinks.find(s => !s.expires_at || Date.parse(s.expires_at) > nowMs)
          : null
        if (activeLink) {
          return sendJson(res, 200, {
            token: activeLink.token,
            shareUrl: `${requestOrigin(req)}/s/${activeLink.token}`,
            firstClickedAt: activeLink.first_clicked_at || '',
            expiresAt: activeLink.expires_at || '',
            products: buildUserLibrary(user.id),
          })
        }
        const token = randomBytes(9).toString('base64url')
        const nowIso = new Date(nowMs).toISOString()
        db.exec('BEGIN IMMEDIATE')
        try {
          if (refresh) revokeUserProductShares.run(user.id, productId)
          insertShareLink.run(token, user.id, productId, nowIso)
          db.exec('COMMIT')
        } catch (error) {
          db.exec('ROLLBACK')
          throw error
        }
        return sendJson(res, 200, {
          token,
          shareUrl: `${requestOrigin(req)}/s/${token}`,
          firstClickedAt: '',
          expiresAt: '',
          products: buildUserLibrary(user.id),
        })
      }

      const imgMatch = pathname.match(/^\/api\/public\/shop\/image\/([^/]+)\/(cover|preview|asset-\d+)$/)
      if (imgMatch && req.method === 'GET') {
        const productId = decodeURIComponent(imgMatch[1]).slice(0, 120)
        const kind = imgMatch[2]
        const snap = getShopSnapshot()
        const hash = snap.imageHashes?.[`${productId}:${kind}`]
        if (!hash) return sendJson(res, 404, { error: '图片不存在。' })
        const etag = `"img-${hash}-j1"`
        res.setHeader('ETag', etag)
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
        if (req.headers['if-none-match'] === etag) {
          res.writeHead(304)
          return res.end()
        }
        const resolved = await resolveShopImage(productId, kind, hash)
        if (!resolved) return sendJson(res, 404, { error: '图片不存在。' })
        res.writeHead(200, { 'Content-Type': resolved.mime, 'Content-Length': resolved.bytes.length })
        return res.end(resolved.bytes)
      }

      if (pathname === '/api/public/shop/redeem' && req.method === 'POST') {
        let body
        try { body = await readRequest(req, maxBodyBytes) }
        catch { return sendJson(res, 400, { error: '请求格式无效。' }) }
        const code = normalizeCardCode(body?.code)
        const productId = str(body?.productId, 120)
        if (!code || code.length < 6) return sendJson(res, 400, { error: '请输入有效的校验码或卡密。' })

        const user = getShopUser(req)

        // 1. Check if it is a single-product activation code first
        const pCode = getProductCode.get(code)
        if (pCode) {
          if (pCode.status === 'revoked') return sendJson(res, 403, { error: '该校验码已作废。' })
          if (!user) {
            if (pCode.status === 'used') return sendJson(res, 409, { error: '该校验码已被使用，如是您本人激活请先登录账号。' })
            return sendJson(res, 200, {
              ok: false,
              needLogin: true,
              code: pCode.code,
              productId: pCode.product_id,
              message: '校验码有效！请先登录或 5 秒注册账号，即可将产品存入账号随时在线使用。',
            })
          }
          db.exec('BEGIN IMMEDIATE')
          try {
            const fresh = getProductCode.get(code)
            const alreadyOwned = Boolean(hasUserProduct.get(user.id, fresh.product_id))
            if (fresh.status === 'used') {
              if (fresh.redeemed_by === user.id || alreadyOwned) {
                db.exec('COMMIT')
                return sendJson(res, 200, {
                  ok: true,
                  mode: 'account',
                  alreadyOwned: true,
                  productId: fresh.product_id,
                  playUrl: `/play/${encodeURIComponent(fresh.product_id)}`,
                  products: buildUserLibrary(user.id),
                })
              }
              db.exec('ROLLBACK')
              return sendJson(res, 409, { error: '该校验码已被其他账号使用。' })
            }
            const nowIso = new Date().toISOString()
            grantUserProduct.run(user.id, fresh.product_id, nowIso, 'code', code)
            markProductCodeUsed.run(user.id, nowIso, code)
            db.exec('COMMIT')
            return sendJson(res, 200, {
              ok: true,
              mode: 'account',
              alreadyOwned,
              productId: fresh.product_id,
              playUrl: `/play/${encodeURIComponent(fresh.product_id)}`,
              products: buildUserLibrary(user.id),
            })
          } catch (error) {
            db.exec('ROLLBACK')
            throw error
          }
        }

        // 2. Otherwise treat as universal points card key
        if (!productId) return sendJson(res, 400, { error: '请选择要兑换的商品。' })
        const configs = readConfigs()
        const cfg = configs[productId]
        if (!cfg?.shop?.listed) return sendJson(res, 404, { error: '该商品暂未上架。' })
        const cost = cfg.shop.pointsCost ?? 1

        const release = getLatestProductHtml(productId)
        if (!release || !release.html) {
          return sendJson(res, 503, { error: '该商品暂未上传可交付文件，请联系小红书「怪有用」处理（本次未扣点）。' })
        }

        const productInfo = workspace.listProductsForShop([productId])[0]
        const productName = productInfo?.name || release.filename.replace(/\.html$/i, '') || productId
        const claimNote = `pts:${code}`

        db.exec('BEGIN IMMEDIATE')
        try {
          const card = getCardKey.get(code)
          if (!card) {
            db.exec('ROLLBACK')
            return sendJson(res, 404, { error: '校验码 / 卡密不存在，请检查是否输入有误。' })
          }
          if (card.status === 'revoked') {
            db.exec('ROLLBACK')
            return sendJson(res, 403, { error: '该卡密已作废。' })
          }

          const existing = findRedemption.get(code, productId)
          const nowIso = new Date().toISOString()
          let remainingPoints = card.remaining_points
          let repeat = Boolean(existing)

          if (!existing) {
            if (card.remaining_points < cost) {
              db.exec('ROLLBACK')
              return sendJson(res, 400, {
                error: card.remaining_points <= 0
                  ? '该卡密点数已用完，请购买新卡密。'
                  : `卡密余额不足（剩余 ${card.remaining_points} 点，本商品需 ${cost} 点）。`,
              })
            }
            remainingPoints = card.remaining_points - cost
            const nextStatus = remainingPoints <= 0 ? 'used' : 'active'
            deductCardKey.run(remainingPoints, nextStatus, nowIso, code)
            insertRedemption.run(randomUUID(), code, productId, productName, cost, nowIso)
          }

          if (user) {
            grantUserProduct.run(user.id, productId, nowIso, 'points', code)
            db.exec('COMMIT')
            return sendJson(res, 200, {
              ok: true,
              mode: 'account',
              repeat,
              productId,
              playUrl: `/play/${encodeURIComponent(productId)}`,
              remainingPoints,
              totalPoints: card.total_points,
              products: buildUserLibrary(user.id),
            })
          }

          // Guest user: also issue/reuse a single-product claim code so they can either download OR import into an account
          const existingClaim = findClaimCodeByNote.get(productId, claimNote)
          const claimCode = existingClaim?.code || createUniqueProductCode(productId, 'CLAIM', claimNote, nowIso)
          db.exec('COMMIT')
          return sendJson(res, 200, {
            ok: true,
            mode: 'guest_choice',
            repeat,
            productId,
            filename: release.filename,
            html: release.html,
            claimCode,
            remainingPoints,
            totalPoints: card.total_points,
          })
        } catch (error) {
          db.exec('ROLLBACK')
          throw error
        }
      }

      if (pathname === '/api/public/shop' && req.method === 'GET') {
        const snap = getShopSnapshot()
        res.setHeader('ETag', snap.etag)
        res.setHeader('Cache-Control', 'public, no-cache')
        if (req.headers['if-none-match'] === snap.etag) {
          res.writeHead(304)
          return res.end()
        }
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
        return res.end(snap.json)
      }

      const eventMatch = pathname.match(/^\/api\/public\/products\/([^/]+)\/event$/)
      if (eventMatch && req.method === 'POST') {
        const productId = decodeURIComponent(eventMatch[1]).slice(0, 120)
        if (!productId) return sendJson(res, 400, { error: '无效的产品 ID。' })
        let body
        try { body = await readRequest(req, maxBodyBytes) }
        catch { return sendJson(res, 400, { error: '无效的事件内容。' }) }
        const type = body?.type
        if (type !== 'open' && type !== 'start' && type !== 'complete') return sendJson(res, 400, { error: '无效的事件类型。' })
        const resultId = str(body?.resultId, 80)
        const visitorRaw = typeof body?.visitorId === 'string' && body.visitorId.trim()
          ? body.visitorId.trim().slice(0, 120)
          : `${req.socket?.remoteAddress || ''}|${req.headers['user-agent'] || ''}`
        const visitorHash = createHash('sha256').update(visitorRaw).digest('hex').slice(0, 32)
        const day = beijingDay()
        db.exec('BEGIN IMMEDIATE')
        try {
          if (type === 'open') incOpenPv.run(productId, day)
          else if (type === 'start') incStartPv.run(productId, day)
          else {
            incCompletePv.run(productId, day)
            if (resultId) incResult.run(productId, day, resultId)
          }
          insertVisitor.run(productId, day, type, visitorHash)
          db.exec('COMMIT')
        } catch (error) {
          db.exec('ROLLBACK')
          throw error
        }
        return sendJson(res, 200, { ok: true })
      }

      const liveMatch = pathname.match(/^\/api\/public\/products\/([^/]+)\/live$/)
      if (liveMatch && req.method === 'GET') {
        const productId = decodeURIComponent(liveMatch[1]).slice(0, 120)
        const settings = readSettings()
        const configs = readConfigs()
        const cfg = configs[productId] ?? defaultProductConfig()
        const shopUrl = `${requestOrigin(req)}/shop`
        let announcement = null
        if (cfg.announcementMode === 'custom') {
          announcement = cfg.announcement.enabled ? { ...cfg.announcement, ctaUrl: cfg.announcement.ctaUrl || shopUrl } : null
        } else if (cfg.announcementMode === 'inherit') {
          announcement = settings.defaultEnabled && settings.announcement.enabled
            ? { ...settings.announcement, ctaUrl: settings.announcement.ctaUrl || shopUrl }
            : null
        }
        return sendJson(res, 200, {
          announcement,
          overrides: cfg.overrides ?? {},
          shopUrl,
        })
      }

      return sendJson(res, 404, { error: '未知的公开接口。' })
    },

    async handleAdmin(req, res, pathname) {
      res.setHeader('Cache-Control', 'no-store')
      if (pathname === '/api/workspace/live/summary' && req.method === 'GET') {
        const uploadedHtmlMeta = Object.fromEntries(
          listUploadedProductHtmlMeta.all().map(r => [r.product_id, { filename: r.filename, bytes: r.bytes, updatedAt: r.updated_at }]),
        )
        return sendJson(res, 200, {
          settings: readSettings(),
          configs: readConfigs(),
          stats: buildStats(),
          deliverableIds: listAllDeliverableIds(),
          uploadedHtmlMeta,
          productCodes: getAllProductCodes(),
        })
      }

      if (pathname === '/api/workspace/live/users' && req.method === 'GET') {
        const allProds = typeof workspace.listProductsForShop === 'function' ? workspace.listProductsForShop() : []
        const codeMap = ensureProductCodes(
          allProds.slice().sort((a, b) => String(a.updatedAt || '').localeCompare(String(b.updatedAt || ''))).map(p => p.id),
        )
        const nameById = new Map(allProds.map(p => [p.id, p.name || '未命名产品']))
        const catalog = allProds
          .map(p => ({ id: p.id, productCode: codeMap[p.id] || '', name: p.name || '未命名产品' }))
          .sort((a, b) => a.productCode.localeCompare(b.productCode))

        const ownedByUser = new Map()
        for (const r of listAllUserProducts.all()) {
          const list = ownedByUser.get(r.user_id) ?? []
          list.push({
            productId: r.product_id,
            productCode: codeMap[r.product_id] || '',
            productName: nameById.get(r.product_id) || r.product_id,
            acquiredAt: r.acquired_at,
            source: r.source,
          })
          ownedByUser.set(r.user_id, list)
        }
        const users = listAllShopUsers.all().map(u => ({
          id: u.id,
          username: u.username,
          nickname: u.nickname,
          points: Number(u.points || 0),
          createdAt: u.created_at,
          products: ownedByUser.get(u.id) ?? [],
        }))
        return sendJson(res, 200, { users, catalog, stats: { totalUsers: users.length, totalGrants: listAllUserProducts.all().length } })
      }

      if (pathname === '/api/workspace/live/users/points') {
        if (req.method !== 'POST') return sendJson(res, 405, { error: '请求方式不受支持。' })
        if (!req.headers.origin || !isSameOrigin(req)) return sendJson(res, 403, { error: '请在本站内操作用户点数。' })
        if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') return sendJson(res, 415, { error: '请求需要使用 JSON。' })
        let body
        try { body = await readRequest(req, maxBodyBytes) }
        catch { return sendJson(res, 400, { error: '请求格式无效。' }) }
        const userId = str(body?.userId, 120)
        const delta = Math.round(Number(body?.delta) || 0)
        if (!userId || !delta || Math.abs(delta) > 500) return sendJson(res, 400, { error: '点数调整范围无效（-500 到 500）。' })
        const target = getShopUserById.get(userId)
        if (!target) return sendJson(res, 404, { error: '未找到该用户。' })
        const nextPoints = Math.max(0, Number(target.points || 0) + delta)
        db.prepare('UPDATE shop_users SET points = ? WHERE id = ?').run(nextPoints, userId)
        return sendJson(res, 200, { ok: true, points: nextPoints })
      }

      if (pathname === '/api/workspace/live/users/grant' || pathname === '/api/workspace/live/users/revoke') {
        if (req.method !== 'POST') return sendJson(res, 405, { error: '请求方式不受支持。' })
        if (!req.headers.origin || !isSameOrigin(req)) return sendJson(res, 403, { error: '请在本站内操作用户权限。' })
        if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') return sendJson(res, 415, { error: '请求需要使用 JSON。' })
        let body
        try { body = await readRequest(req, maxBodyBytes) }
        catch { return sendJson(res, 400, { error: '请求格式无效。' }) }
        const userId = str(body?.userId, 120)
        const productId = str(body?.productId, 120)
        if (!userId || !productId) return sendJson(res, 400, { error: '缺少用户 ID 或产品 ID。' })
        if (!getShopUserById.get(userId)) return sendJson(res, 404, { error: '未找到该用户。' })

        if (pathname.endsWith('/grant')) {
          grantUserProduct.run(userId, productId, new Date().toISOString(), 'admin', 'ADMIN')
          return sendJson(res, 200, { ok: true })
        }

        db.exec('BEGIN IMMEDIATE')
        try {
          revokeUserProduct.run(userId, productId)
          revokeUserProductShares.run(userId, productId)
          db.exec('COMMIT')
        } catch (error) {
          db.exec('ROLLBACK')
          throw error
        }
        return sendJson(res, 200, { ok: true })
      }

      if (pathname === '/api/workspace/live/xhs-orders' && req.method === 'GET') {
        const rows = listXhsOrders.all()
        const orders = rows.map(r => ({
          orderNo: r.order_no,
          userId: r.user_id,
          username: r.username,
          productId: r.product_id,
          productName: r.product_name,
          ocrOrderNo: r.ocr_order_no,
          ocrStatus: r.ocr_status,
          ocrStatusText: r.ocr_status_text,
          ocrSummary: r.ocr_summary,
          reviewStatus: r.review_status,
          createdAt: r.created_at,
          reviewedAt: r.reviewed_at || '',
          screenshotUrl: `/api/workspace/live/xhs-orders/${encodeURIComponent(r.order_no)}/screenshot`,
        }))
        const stats = {
          total: orders.length,
          pending: orders.filter(o => o.reviewStatus === 'pending').length,
          approved: orders.filter(o => o.reviewStatus === 'approved').length,
          revoked: orders.filter(o => o.reviewStatus === 'revoked').length,
        }
        return sendJson(res, 200, { orders, stats })
      }

      const xhsShotMatch = pathname.match(/^\/api\/workspace\/live\/xhs-orders\/([^/]+)\/screenshot$/)
      if (xhsShotMatch && req.method === 'GET') {
        const orderNo = normalizeOrderNo(decodeURIComponent(xhsShotMatch[1]))
        const row = orderNo ? getXhsOrderScreenshot.get(orderNo) : null
        const m = row?.screenshot ? dataImageRe.exec(row.screenshot) : null
        if (!m) return sendJson(res, 404, { error: '订单截图不存在。' })
        const bytes = Buffer.from(m[2], 'base64')
        res.writeHead(200, { 'Content-Type': m[1].toLowerCase(), 'Content-Length': bytes.length, 'Cache-Control': 'private, max-age=86400' })
        return res.end(bytes)
      }

      if (pathname === '/api/workspace/live/xhs-orders/approve' || pathname === '/api/workspace/live/xhs-orders/revoke') {
        if (req.method !== 'POST') return sendJson(res, 405, { error: '请求方式不受支持。' })
        if (!req.headers.origin || !isSameOrigin(req)) return sendJson(res, 403, { error: '请在本站内操作订单审查。' })
        if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') return sendJson(res, 415, { error: '请求需要使用 JSON。' })
        let body
        try { body = await readRequest(req, maxBodyBytes) }
        catch { return sendJson(res, 400, { error: '请求格式无效。' }) }
        const orderNo = normalizeOrderNo(body?.orderNo)
        if (!orderNo) return sendJson(res, 400, { error: '缺少订单编号。' })
        const order = getXhsOrder.get(orderNo)
        if (!order) return sendJson(res, 404, { error: '未找到该订单记录。' })
        const nowIso = new Date().toISOString()

        if (pathname.endsWith('/approve')) {
          updateXhsOrderReview.run('approved', nowIso, orderNo)
          return sendJson(res, 200, { ok: true, orderNo, reviewStatus: 'approved' })
        }

        db.exec('BEGIN IMMEDIATE')
        try {
          updateXhsOrderReview.run('revoked', nowIso, orderNo)
          revokeUserProduct.run(order.user_id, order.product_id)
          revokeUserProductShares.run(order.user_id, order.product_id)
          db.exec('COMMIT')
        } catch (error) {
          db.exec('ROLLBACK')
          throw error
        }
        return sendJson(res, 200, { ok: true, orderNo, reviewStatus: 'revoked' })
      }

      if (pathname === '/api/workspace/live/codes' && req.method === 'GET') {
        const rows = listProductCodes.all()
        const codes = rows.map(r => ({
          code: r.code,
          productId: r.product_id,
          status: r.status,
          note: r.note,
          createdAt: r.created_at,
          redeemedBy: r.redeemed_by || '',
          redeemedAt: r.redeemed_at || '',
        }))
        const stats = {
          total: codes.length,
          active: codes.filter(c => c.status === 'active').length,
          used: codes.filter(c => c.status === 'used').length,
          revoked: codes.filter(c => c.status === 'revoked').length,
        }
        return sendJson(res, 200, { codes, stats })
      }

      if (pathname.startsWith('/api/workspace/live/codes')) {
        if (!['POST', 'DELETE'].includes(req.method)) return sendJson(res, 405, { error: '请求方式不受支持。' })
        if (!req.headers.origin || !isSameOrigin(req)) return sendJson(res, 403, { error: '请在本站内操作校验码。' })
        if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') return sendJson(res, 415, { error: '请求需要使用 JSON。' })
        let body
        try { body = await readRequest(req, maxBodyBytes) }
        catch { return sendJson(res, 400, { error: '校验码请求格式无效。' }) }

        if (pathname === '/api/workspace/live/codes/generate' && req.method === 'POST') {
          const productId = str(body?.productId, 120)
          if (!productId) return sendJson(res, 400, { error: '请选择要绑定校验码的产品。' })
          const count = Math.max(1, Math.min(500, Math.round(Number(body?.count) || 20)))
          const prefix = str(body?.prefix, 8) || 'CP'
          const note = str(body?.note, 80)
          const nowIso = new Date().toISOString()
          const created = []
          db.exec('BEGIN IMMEDIATE')
          try {
            for (let i = 0; i < count; i++) {
              created.push(createUniqueProductCode(productId, prefix, note, nowIso))
            }
            db.exec('COMMIT')
          } catch (error) {
            db.exec('ROLLBACK')
            throw error
          }
          return sendJson(res, 200, { created, count: created.length, productId })
        }

        if (pathname === '/api/workspace/live/codes/revoke' && req.method === 'POST') {
          const code = normalizeCardCode(body?.code)
          if (!code) return sendJson(res, 400, { error: '缺少校验码。' })
          revokeProductCode.run(code)
          return sendJson(res, 200, { ok: true })
        }

        if (pathname === '/api/workspace/live/codes' && req.method === 'DELETE') {
          const code = normalizeCardCode(body?.code)
          if (!code) return sendJson(res, 400, { error: '缺少校验码。' })
          deleteProductCode.run(code)
          return sendJson(res, 200, { ok: true })
        }
        return sendJson(res, 404, { error: '未知的校验码接口。' })
      }

      const uploadHtmlMatch = pathname.match(/^\/api\/workspace\/live\/product\/([^/]+)\/html$/)
      if (uploadHtmlMatch) {
        if (req.method !== 'POST') return sendJson(res, 405, { error: '请求方式不受支持。' })
        if (!req.headers.origin || !isSameOrigin(req)) return sendJson(res, 403, { error: '请在本站内上传文件。' })
        if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') return sendJson(res, 415, { error: '请求需要使用 JSON。' })
        const productId = decodeURIComponent(uploadHtmlMatch[1]).slice(0, 120)
        if (!productId) return sendJson(res, 400, { error: '无效的产品 ID。' })
        let body
        try { body = await readRequest(req, maxHtmlUploadBytes) }
        catch (cause) { return sendJson(res, cause?.message === 'request-too-large' ? 413 : 400, { error: 'HTML 文件过大（上限 32 MB）或格式无效。' }) }
        const html = typeof body?.html === 'string' ? body.html : ''
        if (!html.trim() || !/<html|<!doctype|<body|<script|<div/i.test(html)) {
          return sendJson(res, 400, { error: '请上传有效的 HTML 文件。' })
        }
        const filename = str(body?.filename, 160) || 'buyer.html'
        const bytes = Buffer.byteLength(html, 'utf8')
        const updatedAt = new Date().toISOString()
        upsertProductHtml.run(productId, filename, html, bytes, updatedAt)
        return sendJson(res, 200, { ok: true, productId, filename, bytes, updatedAt })
      }

      if (pathname === '/api/workspace/live/keys' && req.method === 'GET') {
        const rows = listCardKeys.all()
        const redemptions = listRedemptions.all()
        const byCode = new Map()
        for (const r of redemptions) {
          const list = byCode.get(r.code) ?? []
          list.push({ productId: r.product_id, productName: r.product_name, pointsCost: r.points_cost, redeemedAt: r.redeemed_at })
          byCode.set(r.code, list)
        }
        const keys = rows.map(row => ({
          code: row.code,
          totalPoints: row.total_points,
          remainingPoints: row.remaining_points,
          status: row.status,
          note: row.note,
          createdAt: row.created_at,
          lastUsedAt: row.last_used_at || '',
          redemptions: byCode.get(row.code) ?? [],
        }))
        const stats = {
          total: keys.length,
          active: keys.filter(k => k.status === 'active' && k.remainingPoints > 0).length,
          used: keys.filter(k => k.status === 'used' || (k.status === 'active' && k.remainingPoints <= 0)).length,
          revoked: keys.filter(k => k.status === 'revoked').length,
          remainingPoints: keys.filter(k => k.status === 'active').reduce((s, k) => s + k.remainingPoints, 0),
        }
        return sendJson(res, 200, { keys, stats })
      }

      if (pathname.startsWith('/api/workspace/live/keys')) {
        if (!['POST', 'DELETE'].includes(req.method)) return sendJson(res, 405, { error: '请求方式不受支持。' })
        if (!req.headers.origin || !isSameOrigin(req)) return sendJson(res, 403, { error: '请在本站内操作卡密。' })
        if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') return sendJson(res, 415, { error: '请求需要使用 JSON。' })
        let body
        try { body = await readRequest(req, maxBodyBytes) }
        catch { return sendJson(res, 400, { error: '卡密请求格式无效。' }) }

        if (pathname === '/api/workspace/live/keys/generate' && req.method === 'POST') {
          const count = Math.max(1, Math.min(500, Math.round(Number(body?.count) || 10)))
          const points = Math.max(1, Math.min(100, Math.round(Number(body?.points) || 1)))
          const prefix = str(body?.prefix, 8) || 'GYY'
          const note = str(body?.note, 80)
          const nowIso = new Date().toISOString()
          const created = []
          db.exec('BEGIN IMMEDIATE')
          try {
            let guard = 0
            while (created.length < count && guard < count * 10) {
              guard += 1
              const code = generateCardCode(prefix)
              if (getCardKey.get(code)) continue
              insertCardKey.run(code, points, points, note, nowIso)
              created.push(code)
            }
            db.exec('COMMIT')
          } catch (error) {
            db.exec('ROLLBACK')
            throw error
          }
          return sendJson(res, 200, { created, count: created.length, points })
        }

        if (pathname === '/api/workspace/live/keys/revoke' && req.method === 'POST') {
          const code = normalizeCardCode(body?.code)
          if (!code) return sendJson(res, 400, { error: '缺少卡密。' })
          revokeCardKey.run(code)
          return sendJson(res, 200, { ok: true })
        }

        if (pathname === '/api/workspace/live/keys' && req.method === 'DELETE') {
          const code = normalizeCardCode(body?.code)
          if (!code) return sendJson(res, 400, { error: '缺少卡密。' })
          deleteCardKey.run(code)
          return sendJson(res, 200, { ok: true })
        }
        return sendJson(res, 404, { error: '未知的卡密接口。' })
      }

      if (pathname === '/api/workspace/live/quick-list') {
        if (req.method !== 'POST') return sendJson(res, 405, { error: '请求方式不受支持。' })
        if (!req.headers.origin || !isSameOrigin(req)) return sendJson(res, 403, { error: '请在本站内操作远程配置。' })
        if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') return sendJson(res, 415, { error: '请求需要使用 JSON。' })
        let body
        try { body = await readRequest(req, maxBodyBytes) }
        catch { return sendJson(res, 400, { error: '请求数据格式无效。' }) }

        const rawIds = Array.isArray(body?.productIds) ? body.productIds : typeof body?.productId === 'string' ? [body.productId] : []
        const ids = [...new Set(rawIds.map(id => str(id, 120)).filter(Boolean))].slice(0, 200)
        if (!ids.length) return sendJson(res, 400, { error: '请提供要上架的产品 ID。' })

        const configs = readConfigs()
        const updated = {}
        const newlyListedIds = []
        let changed = false

        for (const productId of ids) {
          const existing = configs[productId]
          if (existing) {
            const nextPrice = existing.shop.price || '0.99'
            if (!existing.shop.listed || existing.shop.price !== nextPrice) {
              const next = sanitizeProductConfig({
                ...existing,
                shop: { ...existing.shop, listed: true, price: nextPrice },
              })
              configs[productId] = next
              updated[productId] = next
              if (!existing.shop.listed) newlyListedIds.push(productId)
              changed = true
            } else {
              updated[productId] = existing
            }
          } else {
            const base = defaultProductConfig()
            const next = sanitizeProductConfig({
              ...base,
              shop: { ...base.shop, listed: true, price: '0.99' },
            })
            configs[productId] = next
            updated[productId] = next
            newlyListedIds.push(productId)
            changed = true
          }
        }

        if (changed) {
          setKv.run('products', JSON.stringify(configs))
          liveKvVersion += 1
        }
        return sendJson(res, 200, { configs: updated, newlyListedIds })
      }

      if (req.method !== 'PUT') return sendJson(res, 405, { error: '请求方式不受支持。' })
      if (!req.headers.origin || !isSameOrigin(req)) return sendJson(res, 403, { error: '请在本站内操作远程配置。' })
      if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') return sendJson(res, 415, { error: '请求需要使用 JSON。' })

      let body
      try { body = await readRequest(req, maxBodyBytes) }
      catch { return sendJson(res, 400, { error: '配置数据格式无效。' }) }

      if (pathname === '/api/workspace/live/settings') {
        const next = sanitizeSettings(body)
        setKv.run('settings', JSON.stringify(next))
        liveKvVersion += 1
        return sendJson(res, 200, next)
      }

      const productMatch = pathname.match(/^\/api\/workspace\/live\/product\/([^/]+)$/)
      if (productMatch) {
        const productId = decodeURIComponent(productMatch[1]).slice(0, 120)
        if (!productId) return sendJson(res, 400, { error: '无效的产品 ID。' })
        const configs = readConfigs()
        const next = sanitizeProductConfig(body)
        configs[productId] = next
        setKv.run('products', JSON.stringify(configs))
        liveKvVersion += 1
        return sendJson(res, 200, next)
      }

      return sendJson(res, 404, { error: '未知的远程运营接口。' })
    },
  }
}
