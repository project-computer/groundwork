import { isTauriRuntime } from '@/shared/lib/platform'
import { parseClinicState } from '@groundwork/clinic-core/domain/guards'
import { createEmptyClinicState, type ClinicState } from '@/shared/domain/types'
import { withStore } from './idb'
import { invokeTauri } from './tauri'

export { isClinicState, parseClinicState } from '@groundwork/clinic-core/domain/guards'

/**
 * Persistence seam (ADR 0012): where the clinic document lives. One
 * interface — loadState/saveState — over IndexedDB (browser build,
 * B1.2; localStorage is the legacy fallback). The store imports only
 * this module for document I/O. (ADR-0034 Phase 1: the Tauri/SQLite
 * adapter moved to the shared Rust core for the native apps.)
 */
// The fixture guards (isClinicState/parseClinicState) live in
// @groundwork/clinic-core/domain/guards since the Phase 1 extraction;
// they are re-exported above for existing importers.

/** The document to boot with when nothing valid is persisted. */
export const initialDocument = createEmptyClinicState

/**
 * Where the browser build keeps the clinic document (docs/BACKEND.md B1.2):
 * IndexedDB, the same store family as the photo bytes. It has no practical
 * size limit and does not block the page, unlike localStorage's ~5 MB and
 * synchronous writes. The old localStorage key is read once and migrated.
 */
const IDB_NAME = 'vetcare-document'
const IDB_STORE = 'document'
const IDB_KEY = 'state'
const LEGACY_STORAGE_KEY = 'vetcare:state:v1'

const readLocalDocument = (): unknown => {
  try {
    const raw = window.localStorage.getItem(LEGACY_STORAGE_KEY)
    return raw === null ? null : JSON.parse(raw)
  } catch {
    return null
  }
}

/** IndexedDB first; localStorage only when IndexedDB is unavailable, so the
 * clinic can always save somewhere. */
const loadWebDocument = async (): Promise<unknown> => {
  try {
    const stored = await withStore<unknown>(IDB_NAME, IDB_STORE, 'readonly', (store) => store.get(IDB_KEY))
    if (stored !== undefined) return stored
  } catch {
    return readLocalDocument()
  }
  // One-time migration of a document written by the localStorage build.
  const legacy = readLocalDocument()
  if (legacy !== null) {
    try {
      await withStore(IDB_NAME, IDB_STORE, 'readwrite', (store) => store.put(legacy, IDB_KEY))
      window.localStorage.removeItem(LEGACY_STORAGE_KEY)
    } catch {
      // Keep the old copy if the move fails.
    }
  }
  return legacy
}

/** Loads the document: the Rust store under Tauri (ADR-0036), else
 * IndexedDB (localStorage fallback/migration). */
export const loadState = async (): Promise<ClinicState | null> => {
  try {
    if (isTauriRuntime()) {
      return parseClinicState(await invokeTauri<unknown>('state_load_command'))
    }
    return parseClinicState(await loadWebDocument())
  } catch {
    return null
  }
}

/** Reports why a save failed so the shell can tell the clinic something is wrong. */
export type SaveResult = (error: string | null) => void

const saveWebDocument = async (data: ClinicState): Promise<void> => {
  try {
    await withStore(IDB_NAME, IDB_STORE, 'readwrite', (store) => store.put(data, IDB_KEY))
  } catch (idbError) {
    // Last resort: the old synchronous store, so a browser without
    // IndexedDB still keeps the clinic's work.
    try {
      window.localStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify(data))
    } catch {
      throw idbError
    }
  }
}

const saveDocument = async (data: ClinicState): Promise<void> => {
  if (isTauriRuntime()) {
    await invokeTauri<void>('state_save_command', { state: data })
    return
  }
  await saveWebDocument(data)
}

export const saveState = (data: ClinicState, onResult?: SaveResult): void => {
  void saveDocument(data)
    .then(() => onResult?.(null))
    .catch((error: unknown) => onResult?.(error instanceof Error ? error.message : String(error)))
}
