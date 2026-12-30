import { isTauriRuntime } from '@/shared/lib/platform'
import { isClinicState, parseClinicState } from '@clinic-core/validation/parse'

export { isClinicState, parseClinicState }
import { createEmptyClinicState, type ClinicState } from '@/shared/domain/types'
import { withStore } from './idb'
import { invokeTauri } from './tauri'

/**
 * Persistence seam (ADR 0012): where a document lives. One factory —
 * createDocumentPersistence — over IndexedDB (browser build, B1.2;
 * localStorage is the legacy fallback and one-time migration source) and
 * the Tauri commands (ADR-0036). The store imports only the persistence
 * modules for document I/O. (ADR-0034 Phase 1: the Tauri/SQLite adapter
 * moved to the shared Rust core for the native apps.)
 */

/** Reports why a save failed so the shell can tell the clinic something is wrong. */
export type SaveResult = (error: string | null) => void

/** The document to boot with when nothing valid is persisted. */
export const initialDocument = createEmptyClinicState

interface DocumentPersistenceOptions<T> {
  idbName: string
  legacyStorageKey: string
  tauriLoadCommand: string
  tauriSaveCommand: string
  parse: (value: unknown) => T | null
}

interface DocumentPersistence<T> {
  load: () => Promise<T | null>
  save: (data: T, onResult?: SaveResult) => void
}

const IDB_STORE = 'document'
const IDB_KEY = 'state'

/**
 * Builds a persistence adapter for one document: IndexedDB first in the
 * browser (localStorage fallback + one-time legacy migration), or the Rust
 * store through Tauri commands on the desktop.
 */
export const createDocumentPersistence = <T>({
  idbName,
  legacyStorageKey,
  tauriLoadCommand,
  tauriSaveCommand,
  parse,
}: DocumentPersistenceOptions<T>): DocumentPersistence<T> => {
  const readLegacy = (): unknown => {
    try {
      const raw = window.localStorage.getItem(legacyStorageKey)
      return raw === null ? null : JSON.parse(raw)
    } catch {
      return null
    }
  }

  /** IndexedDB first; localStorage only when IndexedDB is unavailable, so the
   * clinic can always save somewhere. */
  const loadWebDocument = async (): Promise<unknown> => {
    try {
      const stored = await withStore<unknown>(idbName, IDB_STORE, 'readonly', (store) => store.get(IDB_KEY))
      if (stored !== undefined) return stored
    } catch {
      return readLegacy()
    }
    // One-time migration of a document written by the localStorage build.
    const legacy = readLegacy()
    if (legacy !== null) {
      try {
        await withStore(idbName, IDB_STORE, 'readwrite', (store) => store.put(legacy, IDB_KEY))
        window.localStorage.removeItem(legacyStorageKey)
      } catch {
        // Keep the old copy if the move fails.
      }
    }
    return legacy
  }

  const load = async (): Promise<T | null> => {
    try {
      if (isTauriRuntime()) {
        return parse(await invokeTauri<unknown>(tauriLoadCommand))
      }
      return parse(await loadWebDocument())
    } catch {
      return null
    }
  }

  const saveWebDocument = async (data: T): Promise<void> => {
    try {
      await withStore(idbName, IDB_STORE, 'readwrite', (store) => store.put(data, IDB_KEY))
    } catch (idbError) {
      // Last resort: the old synchronous store, so a browser without
      // IndexedDB still keeps the clinic's work.
      try {
        window.localStorage.setItem(legacyStorageKey, JSON.stringify(data))
      } catch {
        throw idbError
      }
    }
  }

  const saveDocument = async (data: T): Promise<void> => {
    if (isTauriRuntime()) {
      await invokeTauri<void>(tauriSaveCommand, { state: data })
      return
    }
    await saveWebDocument(data)
  }

  const save = (data: T, onResult?: SaveResult): void => {
    void saveDocument(data)
      .then(() => onResult?.(null))
      .catch((error: unknown) => onResult?.(error instanceof Error ? error.message : String(error)))
  }

  return { load, save }
}

/**
 * Where the browser build keeps the clinic document (docs/BACKEND.md B1.2):
 * IndexedDB, the same store family as the photo bytes. It has no practical
 * size limit and does not block the page, unlike localStorage's ~5 MB and
 * synchronous writes. The old localStorage key is read once and migrated.
 */
const clinicPersistence = createDocumentPersistence<ClinicState>({
  idbName: 'vetcare-document',
  legacyStorageKey: 'vetcare:state:v1',
  tauriLoadCommand: 'state_load_command',
  tauriSaveCommand: 'state_save_command',
  parse: parseClinicState,
})

export const loadState = clinicPersistence.load

export const saveState = clinicPersistence.save
