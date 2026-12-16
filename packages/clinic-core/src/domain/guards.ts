import { formatMrn } from '../lib/format'
import { PHARMACY_STATE_COLLECTIONS, type PharmacyState } from './pharmacy-document'
import { CLINIC_STATE_COLLECTIONS, normalizeVisit, type ClinicState, type Patient } from './types'

const hasIdentityAndCollections = (value: unknown, identityKey: string, collections: readonly string[]): boolean => {
  if (!value || typeof value !== 'object') return false
  const candidate = value as Record<string, unknown>
  return !!candidate[identityKey] && collections.every((key) => Array.isArray(candidate[key]))
}

const isPharmacyState = (value: unknown): value is PharmacyState =>
  hasIdentityAndCollections(value, 'pharmacy', PHARMACY_STATE_COLLECTIONS)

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

const backfillLegacyPatient = (patient: Patient, index: number): Patient => ({
  ...patient,
  mrn: patient.mrn ?? formatMrn(index + 1),
  allergies: patient.allergies ?? [],
  medicalAlerts: patient.medicalAlerts ?? [],
})

export const isClinicState = (value: unknown): value is ClinicState =>
  hasIdentityAndCollections(value, 'clinic', CLINIC_STATE_COLLECTIONS)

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
    patients: state.patients.map(backfillLegacyPatient),
    visits: state.visits.map(normalizeVisit),
  }
}
