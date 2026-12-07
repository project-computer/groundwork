import { invoke } from '@tauri-apps/api/core'
import { isTauri } from '@/shared/lib/platform'
import { CLINIC_STATE_COLLECTIONS, createEmptyClinicState, normalizeVisit, type ClinicState, type Patient } from '@/shared/domain/types'

/**
 * Persistence seam (ADR 0012): where the clinic document lives. One
 * interface — loadState/saveState — over two adapters: the Tauri SQLite
 * store (desktop) and localStorage (browser build). The store imports only
 * this module for document I/O; the cloud tier plugs in beside it later.
 */

const STORAGE_KEY = 'vetcare:state:v1'

/** Legacy documents (pre-P0 builds) carry collections that no longer exist
 * and patients/visits missing later fields — backfilled here so the reducer
 * never sees undefined arrays or section objects. */
const backfillPatient = (patient: Patient, index: number): Patient => ({
  ...patient,
  mrn: patient.mrn ?? formatLegacyMrn(index + 1),
  allergies: patient.allergies ?? [],
  medicalAlerts: patient.medicalAlerts ?? [],
})

const formatLegacyMrn = (sequence: number, year = new Date().getFullYear()) =>
  `PT-${year}-${String(sequence).padStart(4, '0')}`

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

/** Load order: SQLite first (desktop), localStorage in the browser. */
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
    return parseClinicState(JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? 'null'))
  } catch {
    return null
  }
}

/** Reports why a save failed so the shell can tell the clinic something is wrong. */
export type SaveResult = (error: string | null) => void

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
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data))
    onResult?.(null)
  } catch (error) {
    onResult?.(error instanceof Error ? error.message : String(error))
  }
}
