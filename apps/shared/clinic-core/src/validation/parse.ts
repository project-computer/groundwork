import { formatMrn } from '../lib/format'
import { CLINIC_STATE_COLLECTIONS, normalizeVisit, type ClinicState, type Patient } from '../domain/types'
import { PHARMACY_STATE_COLLECTIONS, type PharmacyState } from '../domain/pharmacy-document'

/**
 * Document guards + parsers, extracted from the persistence seams so every
 * platform validates/backfills identically before state reaches a reducer.
 */

/** Legacy documents (pre-P0 builds) carry collections that no longer exist
 * and patients/visits missing later fields — backfilled here so the reducer
 * never sees undefined arrays or section objects. */
const backfillPatient = (patient: Patient, index: number): Patient => ({
  ...patient,
  mrn: patient.mrn ?? formatMrn(index + 1),
  allergies: patient.allergies ?? [],
  medicalAlerts: patient.medicalAlerts ?? [],
  diagnoses: patient.diagnoses ?? [],
})

/**
 * Strict structural guard so a corrupt or foreign payload never reaches the
 * reducer. The required-collection list is `CLINIC_STATE_COLLECTIONS`; the
 * Rust `validate_state` enforces the same list and is pinned to
 * `apps/core/fixtures/clinic-document.json` by tests.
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

/**
 * Strict structural guard: the pharmacy identity plus every collection.
 * Pinned to `apps/core/fixtures/pharmacy-document.json`, alongside the Rust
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
