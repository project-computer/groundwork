import type { ClinicState, Owner, Patient } from '../domain/types'

export interface PatientSearchResult {
  results: Patient[]
  quickOpenId?: string
}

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

export const findPatientByFullMicrochip = (patients: Patient[], query: string): Patient | undefined => {
  const chip = query.trim().toLowerCase()
  return chip ? patients.find((row) => row.microchip?.toLowerCase() === chip) : undefined
}

export const searchPatients = (data: ClinicState, query: string): PatientSearchResult => {
  const ownerById = new Map(data.owners.map((owner) => [owner.id, owner]))
  const quickOpen = findPatientByFullMicrochip(data.patients, query)
  const results = data.patients
    .filter((row) => matchesPatientSearch(row, ownerById.get(row.ownerId), query))
    .toSorted((a, b) => a.name.localeCompare(b.name))
  return { results, quickOpenId: quickOpen?.id }
}
