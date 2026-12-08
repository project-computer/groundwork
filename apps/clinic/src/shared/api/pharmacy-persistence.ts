import { invoke } from '@tauri-apps/api/core'
import { isTauri } from '@/shared/lib/platform'
import { PHARMACY_STATE_COLLECTIONS, createEmptyPharmacyState, type PharmacyState } from '@/shared/domain/pharmacy-document'
import { withStore } from './idb'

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

/**
 * Strict structural guard: the pharmacy identity plus every collection.
 * Pinned to `fixtures/pharmacy-document.json`, alongside the Rust
 * `validate_pharmacy_state`.
 */
const isPharmacyState = (value: unknown): value is PharmacyState => {
  if (!value || typeof value !== 'object') return false
  const candidate = value as Record<string, unknown>
  return !!candidate.pharmacy && PHARMACY_STATE_COLLECTIONS.every((key) => Array.isArray(candidate[key]))
}

/** Backfills collections added after an older pharmacy document was saved. */
export const parsePharmacyState = (raw: unknown): PharmacyState | null => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const candidate = raw as Record<string, unknown>
  if (!candidate.pharmacy || typeof candidate.pharmacy !== 'object') return null
  const filled: Record<string, unknown> = { ...candidate }
  for (const key of PHARMACY_STATE_COLLECTIONS) {
    if (filled[key] === undefined) filled[key] = []
  }
  return isPharmacyState(filled) ? (filled as PharmacyState) : null
}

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
  if (isTauri()) {
    try {
      return parsePharmacyState(await invoke<unknown>('pharmacy_state_load_command'))
    } catch (error) {
      console.error('failed to load pharmacy state', error)
      return null
    }
  }
  try {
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

export const savePharmacyState = (data: PharmacyState, onResult?: PharmacySaveResult): void => {
  if (isTauri()) {
    void invoke('pharmacy_state_save_command', { state: data })
      .then(() => onResult?.(null))
      .catch((error: unknown) => {
        console.error('failed to persist pharmacy state', error)
        onResult?.(error instanceof Error ? error.message : String(error))
      })
    return
  }
  void saveWebDocument(data)
    .then(() => onResult?.(null))
    .catch((error: unknown) => onResult?.(error instanceof Error ? error.message : String(error)))
}
