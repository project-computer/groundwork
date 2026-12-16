/**
 * Test helper for the browser document stores. Tests seed/read the same
 * IndexedDB databases the persistence adapters use, so they drive the real
 * adapters without importing them (the store is the only seam the UI may
 * touch). Mirrors the constants in shared/api/persistence.ts and
 * shared/api/pharmacy-persistence.ts.
 */
const STORE = 'document'
const KEY = 'state'
const CLINIC_DB = 'vetcare-document'
const PHARMACY_DB = 'vetcare-pharmacy-document'

const openDocumentDb = (dbName: string): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    const open = indexedDB.open(dbName, 1)
    open.addEventListener('upgradeneeded', () => {
      if (!open.result.objectStoreNames.contains(STORE)) open.result.createObjectStore(STORE)
    })
    open.addEventListener('success', () => resolve(open.result))
    open.addEventListener('error', () => reject(open.error ?? new Error('IndexedDB is unavailable.')))
  })

const withDocumentStore = async <T>(dbName: string, mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
  const db = await openDocumentDb(dbName)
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

const clearStore = async (dbName: string): Promise<void> => {
  if (typeof indexedDB === 'undefined') return
  try {
    await withDocumentStore(dbName, 'readwrite', (store) => store.clear())
  } catch {
    // Nothing stored yet (the database is created on first use).
  }
}

/** Writes the clinic document a test wants the app to boot with. */
export const seedDocument = async (state: unknown): Promise<void> => {
  await withDocumentStore(CLINIC_DB, 'readwrite', (store) => store.put(state, KEY))
}

/** The clinic document as the app last saved it. */
export const readDocument = async <T = unknown>(): Promise<T | undefined> =>
  (await withDocumentStore(CLINIC_DB, 'readonly', (store) => store.get(KEY))) as T | undefined

/** Empties the clinic document store; called before every test. */
export const clearDocument = (): Promise<void> => clearStore(CLINIC_DB)

/** Writes the pharmacy document a test wants the app to boot with. */
export const seedPharmacyDocument = async (state: unknown): Promise<void> => {
  await withDocumentStore(PHARMACY_DB, 'readwrite', (store) => store.put(state, KEY))
}

/** Empties the pharmacy document store; called before every test (setup.ts). */
export const clearPharmacyDocument = (): Promise<void> => clearStore(PHARMACY_DB)
