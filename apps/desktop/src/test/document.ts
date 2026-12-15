/**
 * Test helper for the browser document store (docs/BACKEND.md B1.2). Tests
 * seed and read the same IndexedDB database the persistence adapter uses, so
 * they still drive the real adapter without importing it (the store is the
 * only seam the UI may touch). Mirrors the constants in
 * shared/api/persistence.ts.
 */
const DB_NAME = 'vetcare-document'
const STORE = 'document'
const KEY = 'state'

const openDocumentDb = (): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    const open = indexedDB.open(DB_NAME, 1)
    open.addEventListener('upgradeneeded', () => {
      if (!open.result.objectStoreNames.contains(STORE)) open.result.createObjectStore(STORE)
    })
    open.addEventListener('success', () => resolve(open.result))
    open.addEventListener('error', () => reject(open.error ?? new Error('IndexedDB is unavailable.')))
  })

const withDocumentStore = async <T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
  const db = await openDocumentDb()
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode)
      const request = run(tx.objectStore(STORE))
      request.addEventListener('success', () => resolve(request.result))
      request.addEventListener('error', () => reject(request.error ?? new Error('Storage failed.')))
    })
  } finally {
    db.close()
  }
}

/** Writes the document a test wants the app to boot with. */
export const seedDocument = async (state: unknown): Promise<void> => {
  await withDocumentStore('readwrite', (store) => store.put(state, KEY))
}

/** The document as the app last saved it. */
export const readDocument = async <T = unknown>(): Promise<T | undefined> =>
  (await withDocumentStore('readonly', (store) => store.get(KEY))) as T | undefined

/** Empties the document store; called before every test. */
export const clearDocument = async (): Promise<void> => {
  if (typeof indexedDB === 'undefined') return
  try {
    await withDocumentStore('readwrite', (store) => store.clear())
  } catch {
    // Nothing stored yet (the database is created on first use).
  }
}
