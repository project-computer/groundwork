/**
 * Test helper for the pharmacy document store. Tests seed and read the same
 * IndexedDB database the pharmacy persistence adapter uses, so they drive the
 * real adapter without importing it (the store is the only seam the UI may
 * touch). Mirrors the constants in shared/api/pharmacy-persistence.ts.
 */
const DB_NAME = 'vetcare-pharmacy-document'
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

/** Writes the pharmacy document a test wants the app to boot with. */
export const seedPharmacyDocument = async (state: unknown): Promise<void> => {
  await withDocumentStore('readwrite', (store) => store.put(state, KEY))
}

/** Empties the pharmacy document store; called after every test. */
export const clearPharmacyDocument = async (): Promise<void> => {
  if (typeof indexedDB === 'undefined') return
  try {
    await withDocumentStore('readwrite', (store) => store.clear())
  } catch {
    // Nothing stored yet (the database is created on first use).
  }
}
