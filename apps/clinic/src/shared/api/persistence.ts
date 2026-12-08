import { invoke } from '@tauri-apps/api/core'
import { isTauri } from '@/shared/lib/platform'
import { formatMrn } from '@/shared/lib/format'
import { CLINIC_STATE_COLLECTIONS, createEmptyClinicState, normalizeVisit, type ClinicState, type Patient } from '@/shared/domain/types'
import { withStore } from './idb'

/**
 * Persistence seam (ADR 0012): where the clinic document lives. One
 * interface — loadState/saveState — over two adapters: the Tauri SQLite
 * store (desktop) and IndexedDB (browser build, B1.2; localStorage is the
 * legacy fallback). The store imports only this module for document I/O;
 * the cloud tier plugs in beside it later.
 */

/** Legacy documents (pre-P0 builds) carry collections that no longer exist
 * and patients/visits missing later fields — backfilled here so the reducer
 * never sees undefined arrays or section objects. */
const backfillPatient = (patient: Patient, index: number): Patient => ({
  ...patient,
  mrn: patient.mrn ?? formatMrn(index + 1),
  allergies: patient.allergies ?? [],
  medicalAlerts: patient.medicalAlerts ?? [],
})

/**
 * Strict structural guard so a corrupt or foreign payload never reaches the
 * reducer. The required-collection list is `CLINIC_STATE_COLLECTIONS`; the
 * Rust `validate_state` enforces the same list and is pinned to
 * `fixtures/clinic-document.json` by tests.
 */
export const isClinicState = (value: unknown): value is ClinicState => {
  if (!value || typeof value !== 'object') return false
  const v = value as Record<string, unknown>
  return !!v.clinic && CLINIC_STATE_COLLECTIONS.every((key) => Array.isArray(v[key]))
}

/**
 * Validates and normalises a foreign document (storage, import): collections
 * added after older persisted documents are backfilled with empty arrays; a
 * collection that is present but not an array is corrupt and rejected —
 * never silently dropped. Returns null when the payload is not a clinic
 * document at all.
 */
export const parseClinicState = (raw: unknown): ClinicState | null => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const candidate = raw as Record<string, unknown>
  if (!candidate.clinic || typeof candidate.clinic !== 'object') return null
  const filled: Record<string, unknown> = { ...candidate }
  for (const key of CLINIC_STATE_COLLECTIONS) {
    if (filled[key] === undefined) filled[key] = []
  }
  if (!isClinicState(filled)) return null
  const state = filled as ClinicState
  return {
    ...state,
    patients: state.patients.map(backfillPatient),
    visits: state.visits.map(normalizeVisit),
  }
}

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

/** Load order: SQLite first (desktop), IndexedDB in the browser. */
export const loadState = async (): Promise<ClinicState | null> => {
  if (isTauri()) {
    try {
      return parseClinicState(await invoke<unknown>('state_load_command'))
    } catch (error) {
      console.error('failed to load clinic state', error)
      return null
    }
  }
  try {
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

export const saveState = (data: ClinicState, onResult?: SaveResult): void => {
  if (isTauri()) {
    void invoke('state_save_command', { state: data })
      .then(() => onResult?.(null))
      .catch((error: unknown) => {
        console.error('failed to persist clinic state', error)
        onResult?.(error instanceof Error ? error.message : String(error))
      })
    return
  }
  void saveWebDocument(data)
    .then(() => onResult?.(null))
    .catch((error: unknown) => onResult?.(error instanceof Error ? error.message : String(error)))
}
