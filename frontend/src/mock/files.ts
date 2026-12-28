/**
 * 제안서 파일 본문 저장소. 브라우저에서는 IndexedDB에 두고, IndexedDB가 없거나 열 수 없으면 메모리에 둔다
 * (메모리에 둔 파일은 새로 고치면 사라진다). 3단계에서는 서버의 파일 폴더가 이 자리를 맡는다.
 */

export interface FileStore {
  put(key: string, blob: Blob): Promise<void>
  /** 없으면 null */
  get(key: string): Promise<Blob | null>
  delete(key: string): Promise<void>
  clear(): Promise<void>
}

export function createMemoryFileStore(): FileStore {
  const map = new Map<string, Blob>()
  return {
    async put(key, blob) {
      map.set(key, blob)
    },
    async get(key) {
      return map.get(key) ?? null
    },
    async delete(key) {
      map.delete(key)
    },
    async clear() {
      map.clear()
    },
  }
}

const IDB_NAME = 'evalone-files'
const IDB_STORE = 'files'

function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(IDB_NAME, 1)
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(IDB_STORE)) request.result.createObjectStore(IDB_STORE)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('IndexedDB를 열 수 없습니다.'))
    request.onblocked = () => reject(new Error('IndexedDB가 다른 탭에서 잠겨 있습니다.'))
  })
}

function runIdb<T>(
  db: IDBDatabase,
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(IDB_STORE, mode)
    const request = work(transaction.objectStore(IDB_STORE))
    transaction.oncomplete = () => resolve(request.result)
    transaction.onerror = () => reject(transaction.error ?? new Error('IndexedDB 작업에 실패했습니다.'))
    transaction.onabort = () => reject(transaction.error ?? new Error('IndexedDB 작업이 취소되었습니다.'))
  })
}

/** IndexedDB 저장소. 쓸 수 없는 환경이면 처음 실패한 때부터 메모리 저장소로 바꿔 쓴다. */
export function createDefaultFileStore(): FileStore {
  const memory = createMemoryFileStore()
  let useMemory = typeof indexedDB === 'undefined'
  let opened: Promise<IDBDatabase> | null = null

  async function attempt<T>(viaIdb: (db: IDBDatabase) => Promise<T>, viaMemory: () => Promise<T>): Promise<T> {
    if (useMemory) return viaMemory()
    try {
      opened ??= openIdb()
      return await viaIdb(await opened)
    } catch (error) {
      console.warn('IndexedDB를 쓸 수 없어 제안서 파일을 메모리에 둡니다. 새로 고치면 올린 파일이 사라집니다.', error)
      useMemory = true
      opened = null
      return viaMemory()
    }
  }

  return {
    put: (key, blob) =>
      attempt(
        async (db) => {
          await runIdb(db, 'readwrite', (store) => store.put(blob, key))
        },
        () => memory.put(key, blob),
      ),
    get: (key) =>
      attempt(
        async (db) => {
          const value: unknown = await runIdb(db, 'readonly', (store) => store.get(key))
          return value instanceof Blob ? value : null
        },
        () => memory.get(key),
      ),
    delete: (key) =>
      attempt(
        async (db) => {
          await runIdb(db, 'readwrite', (store) => store.delete(key))
        },
        () => memory.delete(key),
      ),
    clear: () =>
      attempt(
        async (db) => {
          await runIdb(db, 'readwrite', (store) => store.clear())
        },
        () => memory.clear(),
      ),
  }
}
