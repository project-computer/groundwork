/**
 * One IndexedDB object-store operation, shared by the two browser adapters:
 * the clinic document (`persistence.ts`) and the attachment bytes
 * (`photos.ts`). A connection is opened per call and closed after it, so a
 * browser never leaves a stale handle behind and tests can reset the store.
 */
export const withStore = async <T>(
  dbName: string,
  storeName: string,
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> => {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open(dbName, 1)
    open.addEventListener('upgradeneeded', () => {
      if (!open.result.objectStoreNames.contains(storeName)) open.result.createObjectStore(storeName)
    })
    open.addEventListener('success', () => resolve(open.result))
    open.addEventListener('error', () => reject(open.error ?? new Error('IndexedDB is unavailable.')))
  })
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(storeName, mode)
      const request = run(tx.objectStore(storeName))
      request.addEventListener('success', () => resolve(request.result))
      request.addEventListener('error', () => reject(request.error ?? new Error('Storage failed.')))
    })
  } finally {
    db.close()
  }
}
