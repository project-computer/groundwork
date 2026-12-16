import type { ClinicState, Owner, Patient } from '../domain/types'

/**
 * Patient search predicate shared by every platform (extracted from the
 * desktop patients view in Phase 2, ADR-0046; the desktop app re-exports
 * this module via `shared/lib/patient-search` like format/schedule).
 * Case-insensitive substring over name, MRN, microchip, Owner name and
 * Owner phone — plus full-chip quick-open: a scanner types the whole
 * chip at once and the Patient opens immediately.
 */
export interface PatientSearchResult {
  results: Patient[]
  /** Set when the query is one patient's full microchip number. */
  quickOpenId?: string
}

/** Case-insensitive matcher: query (trimmed) against name, MRN, microchip,
 * Owner name and Owner phone. An empty query matches every Patient. */
export const matchesPatientSearch = (patient: Patient, owner: Owner | undefined, query: string): boolean => {
  const needle = query.trim().toLowerCase()
  if (!needle) return true
  return (
    patient.name.toLowerCase().includes(needle) ||
    patient.mrn.toLowerCase().includes(needle) ||
    (patient.microchip?.toLowerCase().includes(needle) ?? false) ||
    (owner?.name.toLowerCase().includes(needle) ?? false) ||
    (owner?.phone.toLowerCase().includes(needle) ?? false)
  )
}

/** The Patient whose microchip exactly equals the (trimmed) query,
 * case-insensitively — the scanner quick-open rule. */
export const findPatientByFullMicrochip = (patients: Patient[], query: string): Patient | undefined => {
  const chip = query.trim().toLowerCase()
  return chip ? patients.find((row) => row.microchip?.toLowerCase() === chip) : undefined
}

/** Search results sorted by patient name, plus the full-chip quick-open id
 * when the query is exactly one patient's microchip number. */
export const searchPatients = (data: ClinicState, query: string): PatientSearchResult => {
  const ownerById = new Map(data.owners.map((owner) => [owner.id, owner]))
  const quickOpen = findPatientByFullMicrochip(data.patients, query)
  const results = data.patients
    .filter((row) => matchesPatientSearch(row, ownerById.get(row.ownerId), query))
    .toSorted((a, b) => a.name.localeCompare(b.name))
  return { results, quickOpenId: quickOpen?.id }
}
