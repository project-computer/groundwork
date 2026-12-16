import { parsePharmacyState } from '@groundwork/clinic-core/domain/guards'
import { createEmptyPharmacyState, type PharmacyState } from '@/shared/domain/pharmacy-document'
import { isTauriRuntime } from '@/shared/lib/platform'
import { withStore } from './idb'
import { invokeTauri } from './tauri'

/**
 * Persistence seam for the pharmacy document. It is deliberately separate
 * from the clinic's: its own SQLite row on the desktop (`pharmacy_state`),
 * its own IndexedDB database in the browser, and its own localStorage
 * fallback. The two systems can be backed up, synced or reset independently.
 */

const LEGACY_STORAGE_KEY = 'vetcare:pharmacy-state:v1'
const IDB_NAME = 'vetcare-pharmacy-document'
const IDB_STORE = 'document'
const IDB_KEY = 'state'

// The pharmacy guard (isPharmacyState/parsePharmacyState) lives in
// @groundwork/clinic-core/domain/guards since the backup/photo extraction
// (issue #110); it is re-exported here for existing importers, as
// parseClinicState is in persistence.ts.
export { parsePharmacyState } from '@groundwork/clinic-core/domain/guards'

/** The document to boot with when nothing valid is persisted. */
export const initialPharmacyDocument = createEmptyPharmacyState

const readLegacy = (): unknown => {
  try {
    const raw = window.localStorage.getItem(LEGACY_STORAGE_KEY)
    return raw === null ? null : JSON.parse(raw)
  } catch {
    return null
  }
}

const loadWebDocument = async (): Promise<unknown> => {
  try {
    const stored = await withStore<unknown>(IDB_NAME, IDB_STORE, 'readonly', (store) => store.get(IDB_KEY))
    if (stored !== undefined) return stored
  } catch {
    return readLegacy()
  }
  const legacy = readLegacy()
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

export const loadPharmacyState = async (): Promise<PharmacyState | null> => {
  try {
    if (isTauriRuntime()) {
      return parsePharmacyState(await invokeTauri<unknown>('pharmacy_state_load_command'))
    }
    return parsePharmacyState(await loadWebDocument())
  } catch {
    return null
  }
}

export type PharmacySaveResult = (error: string | null) => void

const saveWebDocument = async (data: PharmacyState): Promise<void> => {
  try {
    await withStore(IDB_NAME, IDB_STORE, 'readwrite', (store) => store.put(data, IDB_KEY))
  } catch (idbError) {
    try {
      window.localStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify(data))
    } catch {
      throw idbError
    }
  }
}

const saveDocument = async (data: PharmacyState): Promise<void> => {
  if (isTauriRuntime()) {
    await invokeTauri<void>('pharmacy_state_save_command', { state: data })
    return
  }
  await saveWebDocument(data)
}

export const savePharmacyState = (data: PharmacyState, onResult?: PharmacySaveResult): void => {
  void saveDocument(data)
    .then(() => onResult?.(null))
    .catch((error: unknown) => onResult?.(error instanceof Error ? error.message : String(error)))
}
