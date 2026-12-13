export type CachedRecordEntry = {
  key: string
  revision: number
  cacheTag: string
  value: unknown
}

export type CachedProductEntry = {
  id: string
  hash: string
  value: unknown
}

export type CachedProductsMeta = {
  name: 'products'
  productsRevision: number
  productsCacheTag: string
  productOrder: string[]
}

export type WorkspaceCache = {
  getRecord: (key: string) => Promise<CachedRecordEntry | undefined>
  putRecord: (entry: CachedRecordEntry) => Promise<void>
  deleteRecord: (key: string) => Promise<void>
  getAllProducts: () => Promise<CachedProductEntry[]>
  getProductsMeta: () => Promise<CachedProductsMeta | undefined>
  applyProductChanges: (upserts: CachedProductEntry[], deletes: string[], meta: CachedProductsMeta) => Promise<void>
  clearProducts: () => Promise<void>
  clear: () => Promise<void>
}

const noopCache: WorkspaceCache = {
  getRecord: async () => undefined,
  putRecord: async () => {},
  deleteRecord: async () => {},
  getAllProducts: async () => [],
  getProductsMeta: async () => undefined,
  applyProductChanges: async () => {},
  clearProducts: async () => {},
  clear: async () => {},
}

function idbRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

function idbTransactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted.'))
  })
}

/** Browser IndexedDB mirror for server workspace records and per-product payloads. */
export function createBrowserWorkspaceCache(dbName = 'mpf-workspace-cache-v1'): WorkspaceCache {
  if (typeof indexedDB === 'undefined') return noopCache

  let opening: Promise<IDBDatabase> | undefined

  function openDb(): Promise<IDBDatabase> {
    if (opening) return opening
    opening = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(dbName, 1)
      request.onupgradeneeded = () => {
        const db = request.result
        if (!db.objectStoreNames.contains('records')) db.createObjectStore('records', { keyPath: 'key' })
        if (!db.objectStoreNames.contains('products')) db.createObjectStore('products', { keyPath: 'id' })
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'name' })
      }
      request.onsuccess = () => {
        const db = request.result
        db.onversionchange = () => {
          db.close()
          opening = undefined
        }
        resolve(db)
      }
      request.onerror = () => {
        opening = undefined
        reject(request.error)
      }
    })
    return opening
  }

  async function run<T>(
    stores: string[],
    mode: IDBTransactionMode,
    work: (tx: IDBTransaction) => Promise<T>,
    fallback: T,
  ): Promise<T> {
    try {
      const db = await openDb()
      const tx = db.transaction(stores, mode)
      const done = mode === 'readwrite' ? idbTransactionDone(tx) : undefined
      const result = await work(tx)
      if (done) await done
      return result
    } catch {
      return fallback
    }
  }

  return {
    getRecord: key => run(['records'], 'readonly', async tx => {
      const result = await idbRequest(tx.objectStore('records').get(key))
      return result as CachedRecordEntry | undefined
    }, undefined),

    putRecord: entry => run(['records'], 'readwrite', async tx => {
      tx.objectStore('records').put(entry)
    }, undefined),

    deleteRecord: key => run(['records'], 'readwrite', async tx => {
      tx.objectStore('records').delete(key)
    }, undefined),

    getAllProducts: () => run(['products'], 'readonly', async tx => {
      const result = await idbRequest(tx.objectStore('products').getAll())
      return Array.isArray(result) ? (result as CachedProductEntry[]) : []
    }, []),

    getProductsMeta: () => run(['meta'], 'readonly', async tx => {
      const result = await idbRequest(tx.objectStore('meta').get('products'))
      return result as CachedProductsMeta | undefined
    }, undefined),

    applyProductChanges: (upserts, deletes, meta) => run(['products', 'meta'], 'readwrite', async tx => {
      const productsStore = tx.objectStore('products')
      for (const id of deletes) productsStore.delete(id)
      for (const entry of upserts) productsStore.put(entry)
      tx.objectStore('meta').put(meta)
    }, undefined),

    clearProducts: () => run(['products', 'meta'], 'readwrite', async tx => {
      tx.objectStore('products').clear()
      tx.objectStore('meta').delete('products')
    }, undefined),

    clear: () => run(['records', 'products', 'meta'], 'readwrite', async tx => {
      tx.objectStore('records').clear()
      tx.objectStore('products').clear()
      tx.objectStore('meta').clear()
    }, undefined),
  }
}

export function createMemoryWorkspaceCache(): WorkspaceCache {
  const records = new Map<string, CachedRecordEntry>()
  const products = new Map<string, CachedProductEntry>()
  let productsMeta: CachedProductsMeta | undefined

  return {
    getRecord: async key => {
      const entry = records.get(key)
      return entry ? structuredClone(entry) : undefined
    },
    putRecord: async entry => {
      records.set(entry.key, structuredClone(entry))
    },
    deleteRecord: async key => {
      records.delete(key)
    },
    getAllProducts: async () => [...products.values()].map(entry => structuredClone(entry)),
    getProductsMeta: async () => productsMeta ? structuredClone(productsMeta) : undefined,
    applyProductChanges: async (upserts, deletes, meta) => {
      for (const id of deletes) products.delete(id)
      for (const entry of upserts) products.set(entry.id, structuredClone(entry))
      productsMeta = structuredClone(meta)
    },
    clearProducts: async () => {
      products.clear()
      productsMeta = undefined
    },
    clear: async () => {
      records.clear()
      products.clear()
      productsMeta = undefined
    },
  }
}

export const workspaceCache = createBrowserWorkspaceCache()
