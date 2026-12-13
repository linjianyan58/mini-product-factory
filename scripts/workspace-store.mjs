import { DatabaseSync } from 'node:sqlite'
import { createHash, randomUUID } from 'node:crypto'
import { isSameOrigin, readRequest, sendJson } from './model-gateway.mjs'

const known = ['products','operations-v3','theme-library','template-library','task-models']
const lists = ['products','template-library']
const current = 'current'
const old = 'before-restore'
const maxBytes = 256 * 1024 * 1024
const splitMarker = '__split__'
const batchLimit = 5000
const chunkSize = 200

const sha256 = (text) => createHash('sha256').update(text).digest('hex')

function productMeta(product) {
  const id = typeof product?.id === 'string' ? product.id : ''
  const engineId = typeof product?.engineId === 'string' && product.engineId ? product.engineId : 'quiz'
  const updatedAt = typeof product?.updatedAt === 'string' ? product.updatedAt : ''
  const name = typeof product?.info?.name === 'string' ? product.info.name : ''
  return { id, engineId, updatedAt, name }
}

function validProductArray(value) {
  return Array.isArray(value) && value.every(item => item && typeof item === 'object' && !Array.isArray(item) && typeof item.id === 'string' && item.id.length > 0)
}

function coreFields(ops) {
  return {
    schemaVersion: 1,
    series: Array.isArray(ops?.series) ? ops.series : [],
    tasks: Array.isArray(ops?.tasks) ? ops.tasks : [],
    metadata: ops?.metadata && typeof ops.metadata === 'object' && !Array.isArray(ops.metadata) ? ops.metadata : {},
    reports: Array.isArray(ops?.reports) ? ops.reports : [],
    metrics: Array.isArray(ops?.metrics) ? ops.metrics : [],
    inspirationRuns: Array.isArray(ops?.inspirationRuns) ? ops.inspirationRuns : [],
  }
}

function splitOpsCore(ops) {
  return { __splitOps__: 1, ...coreFields(ops) }
}

function versionMetaJson(v) {
  return JSON.stringify({
    schemaVersion: 1,
    id: v.id,
    productId: v.productId,
    name: v.name,
    notes: v.notes,
    createdAt: v.createdAt,
  })
}

function releaseMetaJson(r) {
  return JSON.stringify({
    schemaVersion: 1,
    id: r.id,
    productId: r.productId,
    versionId: r.versionId,
    reportId: r.reportId,
    createdAt: r.createdAt,
    filename: r.filename,
    html: '',
    bytes: r.bytes,
    sha256: r.sha256,
    kind: r.kind,
  })
}

function marketingSummaryOf(pack) {
  return { ...pack, cover: '', preview: '', assets: [] }
}

export function openWorkspace(path, needsSetup) {
  const db = new DatabaseSync(path)
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA busy_timeout=5000;
    PRAGMA cache_size=-8000;
    PRAGMA temp_store=FILE;
    PRAGMA mmap_size=0;
    CREATE TABLE IF NOT EXISTS workspace (slot TEXT NOT NULL, key TEXT NOT NULL, revision INTEGER NOT NULL, value TEXT NOT NULL, cache_tag TEXT, PRIMARY KEY(slot,key));
    CREATE TABLE IF NOT EXISTS workspace_sessions (token TEXT PRIMARY KEY, expires INTEGER NOT NULL, credential TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS workspace_products (
      slot TEXT NOT NULL,
      id TEXT NOT NULL,
      position INTEGER NOT NULL,
      engine_id TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      name TEXT NOT NULL,
      hash TEXT NOT NULL,
      value TEXT NOT NULL,
      PRIMARY KEY(slot, id)
    );
    CREATE INDEX IF NOT EXISTS idx_workspace_products_slot_pos ON workspace_products(slot, position);
    CREATE TABLE IF NOT EXISTS workspace_marketing (
      slot TEXT NOT NULL,
      product_id TEXT NOT NULL,
      hash TEXT NOT NULL,
      value TEXT NOT NULL,
      summary TEXT,
      PRIMARY KEY(slot, product_id)
    );
    CREATE TABLE IF NOT EXISTS workspace_versions (
      slot TEXT NOT NULL,
      id TEXT NOT NULL,
      product_id TEXT NOT NULL,
      position INTEGER NOT NULL,
      hash TEXT NOT NULL,
      meta TEXT NOT NULL,
      value TEXT NOT NULL,
      PRIMARY KEY(slot, id)
    );
    CREATE INDEX IF NOT EXISTS idx_workspace_versions_slot_pos ON workspace_versions(slot, position);
    CREATE TABLE IF NOT EXISTS workspace_releases (
      slot TEXT NOT NULL,
      id TEXT NOT NULL,
      product_id TEXT NOT NULL,
      position INTEGER NOT NULL,
      hash TEXT NOT NULL,
      meta TEXT NOT NULL,
      html TEXT NOT NULL,
      archive TEXT,
      PRIMARY KEY(slot, id)
    );
    CREATE INDEX IF NOT EXISTS idx_workspace_releases_slot_pos ON workspace_releases(slot, position);
  `)
  if (!db.prepare('PRAGMA table_info(workspace)').all().some(column => column.name === 'cache_tag')) {
    db.exec('ALTER TABLE workspace ADD COLUMN cache_tag TEXT')
  }
  db.exec('UPDATE workspace SET cache_tag = lower(hex(randomblob(16))) WHERE cache_tag IS NULL')

  const record = db.prepare('SELECT value FROM workspace WHERE slot = ? AND key = ?')
  const version = db.prepare('SELECT revision, cache_tag FROM workspace WHERE slot = ? AND key = ?')
  const allVersions = db.prepare('SELECT key, revision, cache_tag FROM workspace WHERE slot = ?')
  const list = db.prepare('SELECT key, revision, value FROM workspace WHERE slot = ?')
  const write = db.prepare('INSERT INTO workspace(slot,key,revision,value,cache_tag) VALUES(?,?,?,?,?) ON CONFLICT(slot,key) DO UPDATE SET revision=excluded.revision,value=excluded.value,cache_tag=excluded.cache_tag')
  const empty = db.prepare('SELECT 1 FROM workspace WHERE slot = ? LIMIT 1')
  const clearRecovery = db.prepare('DELETE FROM workspace WHERE slot = ?')
  const copyRecovery = db.prepare('INSERT INTO workspace(slot,key,revision,value,cache_tag) SELECT ?,key,revision,value,cache_tag FROM workspace WHERE slot = ?')
  const clearProducts = db.prepare('DELETE FROM workspace_products WHERE slot = ?')
  const copyProducts = db.prepare('INSERT INTO workspace_products(slot,id,position,engine_id,updated_at,name,hash,value) SELECT ?,id,position,engine_id,updated_at,name,hash,value FROM workspace_products WHERE slot = ?')
  const upsertProduct = db.prepare(`
    INSERT INTO workspace_products(slot,id,position,engine_id,updated_at,name,hash,value)
    VALUES(?,?,?,?,?,?,?,?)
    ON CONFLICT(slot,id) DO UPDATE SET
      position=excluded.position,
      engine_id=excluded.engine_id,
      updated_at=excluded.updated_at,
      name=excluded.name,
      hash=excluded.hash,
      value=excluded.value
  `)
  const deleteProduct = db.prepare('DELETE FROM workspace_products WHERE slot = ? AND id = ?')
  const updateProductPosition = db.prepare('UPDATE workspace_products SET position = ? WHERE slot = ? AND id = ?')
  const listProductValues = db.prepare('SELECT value FROM workspace_products WHERE slot = ? ORDER BY position ASC, rowid ASC')
  const listProductIds = db.prepare('SELECT id FROM workspace_products WHERE slot = ? ORDER BY position ASC, rowid ASC')
  const listProductCatalog = db.prepare('SELECT id, engine_id, updated_at, name FROM workspace_products WHERE slot = ? ORDER BY updated_at DESC')
  const listProductManifest = db.prepare('SELECT id, engine_id, updated_at, name, hash FROM workspace_products WHERE slot = ? ORDER BY position ASC, rowid ASC')
  const getProductForShop = db.prepare('SELECT id, engine_id, updated_at, value FROM workspace_products WHERE slot = ? AND id = ?')
  const getMarketingForShop = db.prepare('SELECT value FROM workspace_marketing WHERE slot = ? AND product_id = ?')
  const maxProductPos = db.prepare('SELECT coalesce(max(position), -1) AS max_pos FROM workspace_products WHERE slot = ?')

  try { db.exec('ALTER TABLE workspace_marketing ADD COLUMN summary TEXT') } catch { /* column already exists */ }
  const clearMarketing = db.prepare('DELETE FROM workspace_marketing WHERE slot = ?')
  const copyMarketing = db.prepare('INSERT INTO workspace_marketing(slot,product_id,hash,value,summary) SELECT ?,product_id,hash,value,summary FROM workspace_marketing WHERE slot = ?')
  const upsertMarketing = db.prepare('INSERT INTO workspace_marketing(slot,product_id,hash,value,summary) VALUES(?,?,?,?,?) ON CONFLICT(slot,product_id) DO UPDATE SET hash=excluded.hash,value=excluded.value,summary=excluded.summary')
  const updateMarketingSummary = db.prepare('UPDATE workspace_marketing SET summary = ? WHERE slot = ? AND product_id = ?')
  const deleteMarketing = db.prepare('DELETE FROM workspace_marketing WHERE slot = ? AND product_id = ?')
  const listMarketing = db.prepare('SELECT product_id, hash, value FROM workspace_marketing WHERE slot = ?')
  const listMarketingSummaries = db.prepare('SELECT product_id, hash, summary FROM workspace_marketing WHERE slot = ?')

  const clearVersions = db.prepare('DELETE FROM workspace_versions WHERE slot = ?')
  const copyVersions = db.prepare('INSERT INTO workspace_versions(slot,id,product_id,position,hash,meta,value) SELECT ?,id,product_id,position,hash,meta,value FROM workspace_versions WHERE slot = ?')
  const upsertVersion = db.prepare('INSERT INTO workspace_versions(slot,id,product_id,position,hash,meta,value) VALUES(?,?,?,?,?,?,?) ON CONFLICT(slot,id) DO UPDATE SET product_id=excluded.product_id,position=excluded.position,hash=excluded.hash,meta=excluded.meta,value=excluded.value')
  const deleteVersion = db.prepare('DELETE FROM workspace_versions WHERE slot = ? AND id = ?')
  const listVersionRows = db.prepare('SELECT id, product_id, position, hash, meta, value FROM workspace_versions WHERE slot = ? ORDER BY position ASC, rowid ASC')
  const listVersionManifest = db.prepare('SELECT id, product_id, hash, meta FROM workspace_versions WHERE slot = ? ORDER BY position ASC, rowid ASC')
  const listVersionPositions = db.prepare('SELECT id, position FROM workspace_versions WHERE slot = ?')
  const maxVersionPos = db.prepare('SELECT coalesce(max(position), -1) AS max_pos FROM workspace_versions WHERE slot = ?')

  const clearReleases = db.prepare('DELETE FROM workspace_releases WHERE slot = ?')
  const copyReleases = db.prepare('INSERT INTO workspace_releases(slot,id,product_id,position,hash,meta,html,archive) SELECT ?,id,product_id,position,hash,meta,html,archive FROM workspace_releases WHERE slot = ?')
  const upsertRelease = db.prepare('INSERT INTO workspace_releases(slot,id,product_id,position,hash,meta,html,archive) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(slot,id) DO UPDATE SET product_id=excluded.product_id,position=excluded.position,hash=excluded.hash,meta=excluded.meta,html=excluded.html,archive=excluded.archive')
  const deleteRelease = db.prepare('DELETE FROM workspace_releases WHERE slot = ? AND id = ?')
  const listReleaseRows = db.prepare('SELECT id, product_id, position, hash, meta, html, archive FROM workspace_releases WHERE slot = ? ORDER BY position ASC, rowid ASC')
  const listReleaseMetas = db.prepare('SELECT meta FROM workspace_releases WHERE slot = ? ORDER BY position ASC, rowid ASC')
  const getReleasePayload = db.prepare('SELECT id, html, archive FROM workspace_releases WHERE slot = ? AND id = ?')
  const listReleasePositions = db.prepare('SELECT id, position FROM workspace_releases WHERE slot = ?')
  const maxReleasePos = db.prepare('SELECT coalesce(max(position), -1) AS max_pos FROM workspace_releases WHERE slot = ?')

  const findSession = db.prepare('SELECT 1 FROM workspace_sessions WHERE token = ? AND expires > ? AND credential = ?')
  const pruneSessions = db.prepare('DELETE FROM workspace_sessions WHERE expires <= ? OR credential <> ?')
  const insertSession = db.prepare('INSERT INTO workspace_sessions(token,expires,credential) VALUES (?,?,?)')
  const removeSession = db.prepare('DELETE FROM workspace_sessions WHERE token = ?')

  function replaceProductsSlot(slot, items) {
    clearProducts.run(slot)
    items.forEach((item, index) => {
      const meta = productMeta(item)
      const serialized = JSON.stringify(item)
      upsertProduct.run(slot, meta.id, index, meta.engineId, meta.updatedAt, meta.name, sha256(serialized), serialized)
    })
  }

  // Migrate legacy single-row JSON products into workspace_products on startup.
  const legacyProductRows = db.prepare("SELECT slot, value FROM workspace WHERE key = 'products' AND value <> ?").all(splitMarker)
  if (legacyProductRows.length) {
    const updateSplit = db.prepare("UPDATE workspace SET value = ? WHERE slot = ? AND key = 'products'")
    db.exec('BEGIN IMMEDIATE')
    try {
      for (const row of legacyProductRows) {
        const parsed = JSON.parse(row.value)
        if (!Array.isArray(parsed)) throw new Error('Legacy products row is not an array.')
        replaceProductsSlot(row.slot, parsed)
        updateSplit.run(splitMarker, row.slot)
      }
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }

  function replaceOpsSplitTables(slot, fullOps) {
    clearMarketing.run(slot)
    if (fullOps?.marketing && typeof fullOps.marketing === 'object') {
      for (const [pid, pack] of Object.entries(fullOps.marketing)) {
        if (!pid || !pack || typeof pack !== 'object') continue
        const serialized = JSON.stringify(pack)
        upsertMarketing.run(slot, pid, sha256(serialized), serialized, JSON.stringify(marketingSummaryOf(pack)))
      }
    }
    clearVersions.run(slot)
    if (Array.isArray(fullOps?.versions)) {
      fullOps.versions.forEach((v, idx) => {
        if (!v || typeof v !== 'object' || typeof v.id !== 'string') return
        const serialized = JSON.stringify(v)
        upsertVersion.run(slot, v.id, typeof v.productId === 'string' ? v.productId : '', idx, sha256(serialized), versionMetaJson(v), serialized)
      })
    }
    clearReleases.run(slot)
    if (Array.isArray(fullOps?.releases)) {
      fullOps.releases.forEach((r, idx) => {
        if (!r || typeof r !== 'object' || typeof r.id !== 'string') return
        const meta = releaseMetaJson(r)
        const html = typeof r.html === 'string' ? r.html : ''
        const archive = typeof r.archive === 'string' ? r.archive : null
        upsertRelease.run(slot, r.id, typeof r.productId === 'string' ? r.productId : '', idx, sha256(meta + '\n' + html + '\n' + (archive ?? '')), meta, html, archive)
      })
    }
    return JSON.stringify(splitOpsCore(fullOps))
  }

  function reassembleOps(slot, rawValue) {
    const parsed = JSON.parse(rawValue)
    if (parsed?.__splitOps__ !== 1) return parsed
    return {
      ...coreFields(parsed),
      versions: listVersionRows.all(slot).map(row => JSON.parse(row.value)),
      releases: listReleaseRows.all(slot).map(row => {
        const meta = JSON.parse(row.meta)
        return {
          ...meta,
          html: row.html,
          ...(row.archive ? { archive: row.archive } : {}),
        }
      }),
      marketing: Object.fromEntries(listMarketing.all(slot).map(row => [row.product_id, JSON.parse(row.value)])),
    }
  }

  // Migrate legacy single-row JSON operations-v3 into split tables on startup.
  const opsRowsToMigrate = db.prepare("SELECT slot, value FROM workspace WHERE key = 'operations-v3'").all()
  const unsplitOpsRows = opsRowsToMigrate.filter(row => {
    try { return JSON.parse(row.value)?.__splitOps__ !== 1 }
    catch { return false }
  })
  if (unsplitOpsRows.length) {
    const updateSplitOps = db.prepare("UPDATE workspace SET value = ?, cache_tag = lower(hex(randomblob(16))) WHERE slot = ? AND key = 'operations-v3'")
    db.exec('BEGIN IMMEDIATE')
    try {
      for (const row of unsplitOpsRows) {
        const parsed = JSON.parse(row.value)
        const coreJson = replaceOpsSplitTables(row.slot, parsed)
        updateSplitOps.run(coreJson, row.slot)
      }
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }

  const productsJsonArray = (slot) => '[' + listProductValues.all(slot).map(row => row.value).join(',') + ']'

  const snapshot = (slot) => {
    const rows = list.all(slot)
    const records = Object.fromEntries(rows.map(item => [
      item.key,
      item.key === 'products' && item.value === splitMarker
        ? listProductValues.all(slot).map(row => JSON.parse(row.value))
        : item.key === 'operations-v3'
          ? reassembleOps(slot, item.value)
          : JSON.parse(item.value),
    ]))
    return {
      records,
      revisions: Object.fromEntries(rows.map(item => [item.key, item.revision])),
    }
  }

  function persist(changes, revisions, backup) {
    db.exec('BEGIN IMMEDIATE')
    try {
      if (changes.some(([key]) => (version.get(current,key)?.revision ?? 0) !== revisions[key])) {
        db.exec('ROLLBACK')
        return null
      }
      if (backup) {
        clearRecovery.run(old)
        copyRecovery.run(old,current)
        clearProducts.run(old)
        copyProducts.run(old,current)
        clearMarketing.run(old)
        copyMarketing.run(old,current)
        clearVersions.run(old)
        copyVersions.run(old,current)
        clearReleases.run(old)
        copyReleases.run(old,current)
      }
      const nextRevisions = {}
      const nextCacheTags = {}
      for (const [key,value] of changes) {
        const nextRev = revisions[key] + 1
        const nextTag = randomUUID()
        nextRevisions[key] = nextRev
        nextCacheTags[key] = nextTag
        if (key === 'products') {
          replaceProductsSlot(current, value)
          write.run(current, key, nextRev, splitMarker, nextTag)
        } else if (key === 'operations-v3') {
          const coreJson = replaceOpsSplitTables(current, value)
          write.run(current, key, nextRev, coreJson, nextTag)
        } else {
          write.run(current, key, nextRev, JSON.stringify(value), nextTag)
        }
      }
      db.exec('COMMIT')
      return { revisions: nextRevisions, cacheTags: nextCacheTags }
    } catch (error) { db.exec('ROLLBACK'); throw error }
  }

  function syncProducts(revision, upserts, deletes, order) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const meta = version.get(current, 'products')
      const currentRevision = meta?.revision ?? 0
      if (currentRevision !== revision) {
        db.exec('ROLLBACK')
        return null
      }
      for (const id of deletes) deleteProduct.run(current, id)

      let nextPos = (maxProductPos.get(current)?.max_pos ?? -1) + 1
      const hashes = {}
      const existingRows = new Map(listProductIds.all(current).map((row, idx) => [row.id, idx]))
      for (const item of upserts) {
        const itemMeta = productMeta(item)
        const serialized = JSON.stringify(item)
        const hash = sha256(serialized)
        hashes[itemMeta.id] = hash
        const pos = existingRows.has(itemMeta.id) ? existingRows.get(itemMeta.id) : nextPos++
        upsertProduct.run(current, itemMeta.id, pos, itemMeta.engineId, itemMeta.updatedAt, itemMeta.name, hash, serialized)
      }

      if (order) {
        const finalIds = listProductIds.all(current).map(row => row.id)
        const finalSet = new Set(finalIds)
        const ordered = []
        const seen = new Set()
        for (const id of order) {
          if (finalSet.has(id) && !seen.has(id)) {
            seen.add(id)
            ordered.push(id)
          }
        }
        for (const id of finalIds) {
          if (!seen.has(id)) {
            seen.add(id)
            ordered.push(id)
          }
        }
        ordered.forEach((id, pos) => updateProductPosition.run(pos, current, id))
      }

      const nextRevision = currentRevision + 1
      const nextCacheTag = randomUUID()
      write.run(current, 'products', nextRevision, splitMarker, nextCacheTag)
      db.exec('COMMIT')
      return { revision: nextRevision, cacheTag: nextCacheTag, hashes }
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }

  function status(authenticated) {
    return { authenticated,setupRequired:needsSetup(),empty:authenticated && !empty.get(current),
      recovery:authenticated && Boolean(empty.get(old)) }
  }

  function sendRecord(req,res,key,summary = false) {
    const metadata = version.get(current,key)
    const cacheTag = metadata?.cache_tag ?? 'empty'
    const etag = '"' + key + (summary ? '-catalog-v1-' : '-') + cacheTag + '"'
    res.setHeader('ETag',etag)
    res.setHeader('X-Workspace-Cache-Tag', cacheTag)
    res.setHeader('Cache-Control','private, no-cache, must-revalidate')
    res.setHeader('Vary','Cookie')
    if (req.headers['if-none-match']?.split(',').some(candidate => candidate.trim().replace(/^W\//,'') === etag)) {
      res.writeHead(304)
      return res.end()
    }
    const revision = metadata?.revision ?? 0
    let value
    if (summary) {
      const items = metadata
        ? listProductCatalog.all(current).map(({ id, engine_id, updated_at, name }) => ({ id, engineId: engine_id, updatedAt: updated_at, info: { name } }))
        : []
      value = JSON.stringify(items)
    } else if (metadata) {
      if (key === 'products') {
        const raw = record.get(current, key)?.value
        value = raw === splitMarker ? productsJsonArray(current) : raw
      } else if (key === 'operations-v3') {
        const raw = record.get(current, key)?.value
        value = raw ? JSON.stringify(reassembleOps(current, raw)) : raw
      } else {
        value = record.get(current, key)?.value
      }
    }
    res.writeHead(200,{'Content-Type':'application/json; charset=utf-8'})
    return res.end(value ? '{"revision":'+revision+',"value":'+value+'}' : '{"revision":0}')
  }

  function sendManifest(res) {
    const rows = allVersions.all(current)
    const records = Object.fromEntries(rows.map(row => [row.key, { revision: row.revision, cacheTag: row.cache_tag }]))
    const products = rows.some(row => row.key === 'products')
      ? listProductManifest.all(current).map(({ id, engine_id, updated_at, name, hash }) => ({
        id, engineId: engine_id, updatedAt: updated_at, info: { name }, hash,
      }))
      : []
    res.setHeader('Cache-Control', 'no-store')
    return sendJson(res, 200, { records, products })
  }

  function sendProductBatch(res, ids) {
    const metadata = version.get(current, 'products')
    const revision = metadata?.revision ?? 0
    const cacheTag = metadata?.cache_tag ?? 'empty'
    const byId = new Map()
    for (let offset = 0; offset < ids.length; offset += chunkSize) {
      const slice = ids.slice(offset, offset + chunkSize)
      const placeholders = slice.map(() => '?').join(',')
      const rows = db.prepare(`SELECT id, hash, value FROM workspace_products WHERE slot = ? AND id IN (${placeholders})`).all(current, ...slice)
      for (const row of rows) byId.set(row.id, row)
    }
    const itemStrings = []
    for (const id of ids) {
      const row = byId.get(id)
      if (!row) continue
      itemStrings.push(`{"id":${JSON.stringify(row.id)},"hash":${JSON.stringify(row.hash)},"value":${row.value}}`)
    }
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' })
    return res.end(`{"revision":${revision},"cacheTag":${JSON.stringify(cacheTag)},"items":[${itemStrings.join(',')}]}`)
  }

  return {
    db,
    close: () => db.close(),
    status,
    shopCacheKey() {
      const pTag = version.get(current, 'products')?.cache_tag ?? 'empty'
      const oTag = version.get(current, 'operations-v3')?.cache_tag ?? 'empty'
      return `${pTag}:${oTag}`
    },
    getLatestReleaseHtml(productId) {
      const row = db.prepare(
        "SELECT meta, html FROM workspace_releases WHERE slot = ? AND product_id = ? AND length(html) > 0 ORDER BY position DESC LIMIT 1",
      ).get(current, productId)
      if (!row || !row.html) return null
      let filename = '数字产品.html'
      let updatedAt = ''
      try {
        const meta = JSON.parse(row.meta)
        if (typeof meta?.filename === 'string' && meta.filename.trim()) filename = meta.filename.trim()
        if (typeof meta?.createdAt === 'string') updatedAt = meta.createdAt
      } catch { /* keep default */ }
      return { filename, html: row.html, updatedAt }
    },
    listDeliverableProductIds() {
      const rows = db.prepare(
        "SELECT DISTINCT product_id FROM workspace_releases WHERE slot = ? AND length(html) > 0",
      ).all(current)
      return rows.map(row => row.product_id)
    },
    getShopProductImage(productId, kind) {
      const nonEmptyStr = (value) => (typeof value === 'string' && value.trim() ? value.trim() : '')
      const mRow = getMarketingForShop.get(current, productId)
      if (mRow?.value) {
        try {
          const m = JSON.parse(mRow.value)
          if (kind === 'preview' && nonEmptyStr(m?.preview)) return nonEmptyStr(m.preview)
          if (kind === 'cover' && nonEmptyStr(m?.cover)) return nonEmptyStr(m.cover)
          const assetMatch = /^asset-(\d+)$/.exec(kind)
          if (assetMatch && Array.isArray(m?.assets)) {
            const idx = Number(assetMatch[1])
            const item = m.assets[idx]
            if (nonEmptyStr(item?.data)) return nonEmptyStr(item.data)
          }
        } catch { /* ignore */ }
      }
      if (kind === 'cover') {
        const pRow = getProductForShop.get(current, productId)
        if (pRow?.value) {
          try {
            const p = JSON.parse(pRow.value)
            return nonEmptyStr(p?.info?.cover)
          } catch { /* ignore */ }
        }
      }
      return ''
    },
    listProductsForShop(onlyIds) {
      const ids = Array.isArray(onlyIds)
        ? [...new Set(onlyIds.filter(id => typeof id === 'string' && id))]
        : listProductIds.all(current).map(row => row.id)
      if (ids.length === 0) return []
      const nonEmptyStr = (value) => (typeof value === 'string' && value.trim() ? value.trim() : '')
      const result = []
      for (const id of ids) {
        const row = getProductForShop.get(current, id)
        if (!row) continue
        let parsed = null
        try { parsed = JSON.parse(row.value) } catch { continue }
        let m = null
        const mRow = getMarketingForShop.get(current, id)
        if (mRow?.value) {
          try { m = JSON.parse(mRow.value) } catch { m = null }
        }
        const assets = Array.isArray(m?.assets)
          ? m.assets
              .slice(0, 10)
              .map((a, index) => ({ index, data: nonEmptyStr(a?.data) }))
              .filter(a => a.data)
          : []
        result.push({
          id: row.id,
          engineId: row.engine_id,
          updatedAt: nonEmptyStr(row.updated_at) || nonEmptyStr(parsed?.updatedAt),
          name: nonEmptyStr(m?.name) || nonEmptyStr(parsed?.info?.name),
          subtitle: nonEmptyStr(m?.subtitle) || nonEmptyStr(parsed?.info?.subtitle),
          description: nonEmptyStr(m?.introduction) || nonEmptyStr(parsed?.info?.description),
          cover: nonEmptyStr(m?.cover) || nonEmptyStr(parsed?.info?.cover),
          preview: nonEmptyStr(m?.preview),
          assets,
          selling: nonEmptyStr(m?.selling),
          scenarios: nonEmptyStr(m?.scenarios),
          instructions: nonEmptyStr(m?.instructions),
          delivery: nonEmptyStr(m?.delivery),
          notices: nonEmptyStr(m?.notices),
          faq: nonEmptyStr(m?.faq),
        })
      }
      return result
    },
    sessions:{
      contains:(token,now,credential) => Boolean(findSession.get(token,now,credential)),
      add(token,now,expires,credential) { pruneSessions.run(now,credential);insertSession.run(token,expires,credential) },
      remove:token => removeSession.run(token),
    },
    async handle(req,res,url,authenticated) {
      const route = url.pathname
      if (route === '/api/workspace/status' && req.method === 'GET') {
        return sendJson(res,200,status(authenticated))
      }
      if (needsSetup()) return sendJson(res,403,{error:'请先初始化并登录工作台。'})
      if (route === '/api/workspace/catalog' && req.method === 'GET') return sendRecord(req,res,'products',true)
      if (route === '/api/workspace/manifest' && req.method === 'GET') return sendManifest(res)

      if (route === '/api/workspace/operations/bootstrap' && req.method === 'GET') {
        const metadata = version.get(current, 'operations-v3')
        const revision = metadata?.revision ?? 0
        const cacheTag = metadata?.cache_tag ?? 'empty'
        let core = coreFields({})
        if (metadata) {
          const raw = record.get(current, 'operations-v3')?.value
          if (raw) core = coreFields(JSON.parse(raw))
        }
        const releases = listReleaseMetas.all(current).map(row => JSON.parse(row.meta))
        const marketingManifest = {}
        for (const row of listMarketingSummaries.all(current)) {
          let summaryObj = null
          if (row.summary) {
            try { summaryObj = JSON.parse(row.summary) } catch { summaryObj = null }
          }
          if (!summaryObj) {
            const fullRow = getMarketingForShop.get(current, row.product_id)
            if (fullRow?.value) {
              summaryObj = marketingSummaryOf(JSON.parse(fullRow.value))
              try { updateMarketingSummary.run(JSON.stringify(summaryObj), current, row.product_id) } catch { /* ignore */ }
            }
          }
          if (summaryObj) marketingManifest[row.product_id] = { hash: row.hash, summary: summaryObj }
        }
        const versionManifest = listVersionManifest.all(current).map(row => ({
          id: row.id,
          productId: row.product_id,
          hash: row.hash,
          meta: JSON.parse(row.meta),
        }))
        res.setHeader('Cache-Control', 'no-store')
        return sendJson(res, 200, { revision, cacheTag, core, releases, marketingManifest, versionManifest })
      }

      if (route === '/api/workspace/operations/release' && req.method === 'GET') {
        const id = url.searchParams.get('id') || ''
        if (!id) return sendJson(res, 400, { error: '缺少导出记录 ID。' })
        const row = getReleasePayload.get(current, id)
        if (!row) return sendJson(res, 404, { error: '未找到导出记录文件。' })
        res.setHeader('Cache-Control', 'no-store')
        return sendJson(res, 200, { id: row.id, html: row.html, ...(row.archive ? { archive: row.archive } : {}) })
      }

      if (route === '/api/workspace/operations/details' || route === '/api/workspace/operations/sync') {
        if (req.method !== 'POST') return sendJson(res, 405, { error: '请求方式不受支持。' })
        if (!req.headers.origin || !isSameOrigin(req)) return sendJson(res, 403, { error: '请在本站内操作工作区。' })
        if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') return sendJson(res, 415, { error: '请求需要使用 JSON。' })
        let body
        try { body = await readRequest(req, maxBytes) }
        catch (cause) { return sendJson(res, cause.message === 'request-too-large' ? 413 : 400, { error: '无法读取工作区数据，单次上传上限为 256 MB。' }) }
        if (!body || typeof body !== 'object') return sendJson(res, 400, { error: '运营数据格式无效。' })

        if (route === '/api/workspace/operations/details') {
          const marketingIds = body.marketingIds ?? []
          const versionIds = body.versionIds ?? []
          if (!Array.isArray(marketingIds) || marketingIds.length > batchLimit || marketingIds.some(id => typeof id !== 'string' || !id) ||
            !Array.isArray(versionIds) || versionIds.length > batchLimit || versionIds.some(id => typeof id !== 'string' || !id)) {
            return sendJson(res, 400, { error: '请求的运营详情 ID 列表无效。' })
          }
          const metadata = version.get(current, 'operations-v3')
          const revision = metadata?.revision ?? 0
          const cacheTag = metadata?.cache_tag ?? 'empty'
          const marketing = []
          const uniqueMkt = [...new Set(marketingIds)]
          for (let offset = 0; offset < uniqueMkt.length; offset += chunkSize) {
            const slice = uniqueMkt.slice(offset, offset + chunkSize)
            const placeholders = slice.map(() => '?').join(',')
            const rows = db.prepare(`SELECT product_id, hash, value FROM workspace_marketing WHERE slot = ? AND product_id IN (${placeholders})`).all(current, ...slice)
            for (const row of rows) marketing.push({ productId: row.product_id, hash: row.hash, value: JSON.parse(row.value) })
          }
          const versions = []
          const uniqueVer = [...new Set(versionIds)]
          for (let offset = 0; offset < uniqueVer.length; offset += chunkSize) {
            const slice = uniqueVer.slice(offset, offset + chunkSize)
            const placeholders = slice.map(() => '?').join(',')
            const rows = db.prepare(`SELECT id, hash, value FROM workspace_versions WHERE slot = ? AND id IN (${placeholders})`).all(current, ...slice)
            for (const row of rows) versions.push({ id: row.id, hash: row.hash, value: JSON.parse(row.value) })
          }
          res.setHeader('Cache-Control', 'no-store')
          return sendJson(res, 200, { revision, cacheTag, marketing, versions })
        }

        const revision = body.revision
        const marketingUpserts = body.marketingUpserts
        const marketingDeletes = body.marketingDeletes ?? []
        const versionUpserts = body.versionUpserts ?? []
        const versionDeletes = body.versionDeletes ?? []
        const releaseUpserts = body.releaseUpserts ?? []
        const releaseDeletes = body.releaseDeletes ?? []
        if (!Number.isSafeInteger(revision) || revision < 0 ||
          (body.core !== undefined && (!body.core || typeof body.core !== 'object' || Array.isArray(body.core))) ||
          (marketingUpserts !== undefined && (!marketingUpserts || typeof marketingUpserts !== 'object' || Array.isArray(marketingUpserts))) ||
          !Array.isArray(marketingDeletes) || marketingDeletes.some(id => typeof id !== 'string' || !id) ||
          !Array.isArray(versionUpserts) || !Array.isArray(versionDeletes) || versionDeletes.some(id => typeof id !== 'string' || !id) ||
          !Array.isArray(releaseUpserts) || !Array.isArray(releaseDeletes) || releaseDeletes.some(id => typeof id !== 'string' || !id)) {
          return sendJson(res, 400, { error: '运营同步数据格式无效。' })
        }

        db.exec('BEGIN IMMEDIATE')
        try {
          const meta = version.get(current, 'operations-v3')
          const currentRevision = meta?.revision ?? 0
          if (currentRevision !== revision) {
            db.exec('ROLLBACK')
            return sendJson(res, 409, { error: '另一设备已更新服务器数据。请先保留当前未保存的编辑，再刷新读取服务器版本。' })
          }
          let coreObj
          if (body.core !== undefined) {
            coreObj = splitOpsCore(body.core)
          } else {
            const raw = record.get(current, 'operations-v3')?.value
            coreObj = splitOpsCore(raw ? JSON.parse(raw) : {})
          }

          const marketingHashes = {}
          for (const pid of marketingDeletes) deleteMarketing.run(current, pid)
          if (marketingUpserts) {
            for (const [pid, pack] of Object.entries(marketingUpserts)) {
              if (!pid || !pack || typeof pack !== 'object' || Array.isArray(pack)) continue
              const serialized = JSON.stringify(pack)
              const hash = sha256(serialized)
              marketingHashes[pid] = hash
              upsertMarketing.run(current, pid, hash, serialized, JSON.stringify(marketingSummaryOf(pack)))
            }
          }

          const versionHashes = {}
          for (const id of versionDeletes) deleteVersion.run(current, id)
          if (versionUpserts.length) {
            const existingPos = new Map(listVersionPositions.all(current).map(r => [r.id, r.position]))
            let nextVPos = (maxVersionPos.get(current)?.max_pos ?? -1) + 1
            for (const v of versionUpserts) {
              if (!v || typeof v !== 'object' || typeof v.id !== 'string' || !v.id) continue
              const serialized = JSON.stringify(v)
              const hash = sha256(serialized)
              versionHashes[v.id] = hash
              const pos = existingPos.has(v.id) ? existingPos.get(v.id) : nextVPos++
              upsertVersion.run(current, v.id, typeof v.productId === 'string' ? v.productId : '', pos, hash, versionMetaJson(v), serialized)
            }
          }

          const releaseHashes = {}
          for (const id of releaseDeletes) deleteRelease.run(current, id)
          if (releaseUpserts.length) {
            const existingPos = new Map(listReleasePositions.all(current).map(r => [r.id, r.position]))
            let nextRPos = (maxReleasePos.get(current)?.max_pos ?? -1) + 1
            for (const r of releaseUpserts) {
              if (!r || typeof r !== 'object' || typeof r.id !== 'string' || !r.id) continue
              const mJson = releaseMetaJson(r)
              const html = typeof r.html === 'string' ? r.html : ''
              const archive = typeof r.archive === 'string' ? r.archive : null
              const hash = sha256(mJson + '\n' + html + '\n' + (archive ?? ''))
              releaseHashes[r.id] = hash
              const pos = existingPos.has(r.id) ? existingPos.get(r.id) : nextRPos++
              upsertRelease.run(current, r.id, typeof r.productId === 'string' ? r.productId : '', pos, hash, mJson, html, archive)
            }
          }

          const nextRevision = currentRevision + 1
          const nextCacheTag = randomUUID()
          write.run(current, 'operations-v3', nextRevision, JSON.stringify(coreObj), nextCacheTag)
          db.exec('COMMIT')
          res.setHeader('Cache-Control', 'no-store')
          return sendJson(res, 200, { revision: nextRevision, cacheTag: nextCacheTag, marketingHashes, versionHashes, releaseHashes })
        } catch (error) {
          db.exec('ROLLBACK')
          throw error
        }
      }

      if (route === '/api/workspace/products/batch' || route === '/api/workspace/products/sync') {
        if (req.method !== 'POST') return sendJson(res,405,{error:'请求方式不受支持。'})
        if (!req.headers.origin || !isSameOrigin(req)) return sendJson(res,403,{error:'请在本站内操作工作区。'})
        if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') return sendJson(res,415,{error:'请求需要使用 JSON。'})
        let body
        try { body = await readRequest(req, maxBytes) }
        catch (cause) { return sendJson(res,cause.message === 'request-too-large' ? 413 : 400,{error:'无法读取工作区数据，单次上传上限为 256 MB。'}) }
        if (!body || typeof body !== 'object') return sendJson(res,400,{error:'工作区数据格式无效。'})

        if (route === '/api/workspace/products/batch') {
          if (!Array.isArray(body.ids) || body.ids.length > batchLimit || body.ids.some(id => typeof id !== 'string' || !id)) {
            return sendJson(res,400,{error:'请求的产品 ID 列表无效。'})
          }
          const uniqueIds = [...new Set(body.ids)]
          return sendProductBatch(res, uniqueIds)
        }

        const revision = body.revision
        const upserts = body.upserts ?? []
        const deletes = body.deletes ?? []
        const order = body.order
        if (!Number.isSafeInteger(revision) || revision < 0 ||
          !validProductArray(upserts) ||
          !Array.isArray(deletes) || deletes.some(id => typeof id !== 'string' || !id) ||
          (order !== undefined && (!Array.isArray(order) || order.some(id => typeof id !== 'string' || !id)))) {
          return sendJson(res,400,{error:'产品同步数据格式无效。'})
        }
        const uniqueUpserts = [...new Map(upserts.map(item => [item.id, item])).values()]
        const uniqueDeletes = [...new Set(deletes)]
        const synced = syncProducts(revision, uniqueUpserts, uniqueDeletes, order)
        if (!synced) {
          return sendJson(res,409,{error:'另一设备已更新服务器数据。请先保留当前未保存的编辑，再刷新读取服务器版本。'})
        }
        res.setHeader('Cache-Control', 'no-store')
        return sendJson(res,200,synced)
      }

      const all = route === '/api/workspace'
      const key = url.searchParams.get('key')
      if (!all && (route !== '/api/workspace/record' || !known.includes(key))) return sendJson(res,404,{error:'未知的工作区记录。'})
      if (req.method === 'GET') {
        if (all) return sendJson(res,200,snapshot(url.searchParams.get('previous') === '1' ? old : current))
        return sendRecord(req,res,key)
      }
      if (req.method !== 'PUT') return sendJson(res,405,{error:'请求方式不受支持。'})
      if (!req.headers.origin || !isSameOrigin(req)) return sendJson(res,403,{error:'请在本站内保存工作区。'})
      if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') return sendJson(res,415,{error:'请求需要使用 JSON。'})
      let body
      try { body = await readRequest(req,maxBytes) }
      catch (cause) { return sendJson(res,cause.message === 'request-too-large' ? 413 : 400,{error:'无法读取工作区数据，单次上传上限为 256 MB。'}) }
      if (!body || typeof body !== 'object') return sendJson(res,400,{error:'工作区数据格式无效。'})
      const changes = all ? Object.entries(body.records ?? {}) : [[key,body.value]]
      const revisions = all ? body.revisions : { [key]:body.revision }
      if (!changes.length || !revisions || changes.some(([name,value]) => !known.includes(name) ||
        !Number.isSafeInteger(revisions[name]) || revisions[name] < 0 ||
        (name === 'products' ? !validProductArray(value) : lists.includes(name) ? !Array.isArray(value) : !value || Array.isArray(value) || typeof value !== 'object'))) {
        return sendJson(res,400,{error:'工作区数据格式无效。'})
      }
      const saved = persist(changes,revisions,all && Boolean(empty.get(current)))
      if (!saved) {
        return sendJson(res,409,{error:'另一设备已更新服务器数据。请先保留当前未保存的编辑，再刷新读取服务器版本。'})
      }
      return sendJson(res,200,saved)
    },
  }
}
