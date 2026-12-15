import type { ClinicState, Patient } from '@groundwork/clinic-core'

/**
 * Patient search (Phase 2, T2.5): the web predicate ported exactly —
 * case-insensitive substring over name, MRN, microchip, owner name and
 * owner phone — plus full-chip quick-open: a scanner types the whole
 * chip at once and the patient opens immediately (web patients/index.tsx).
 */

export interface PatientSearchResult {
  results: Patient[]
  /** Set when the query is one patient's full microchip number. */
  quickOpenId?: string
}

export const searchPatients = (data: ClinicState, query: string): PatientSearchResult => {
  const ownerById = new Map(data.owners.map((owner) => [owner.id, owner]))
  const chip = query.trim().toLowerCase()
  const quickOpen = chip ? data.patients.find((row) => row.microchip?.toLowerCase() === chip) : undefined
  const needle = chip
  const results = data.patients
    .filter((row) => {
      if (!needle) return true
      const owner = ownerById.get(row.ownerId)
      return (
        row.name.toLowerCase().includes(needle) ||
        row.mrn.toLowerCase().includes(needle) ||
        (row.microchip?.toLowerCase().includes(needle) ?? false) ||
        (owner?.name.toLowerCase().includes(needle) ?? false) ||
        (owner?.phone.toLowerCase().includes(needle) ?? false)
      )
    })
    .toSorted((a, b) => a.name.localeCompare(b.name))
  return { results, quickOpenId: quickOpen?.id }
}
