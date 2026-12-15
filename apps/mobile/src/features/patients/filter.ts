import type { Owner, Patient } from '@clinic-core/domain/types'

/**
 * Patient search predicate — the same fields as the desktop registry
 * (name, MRN, microchip, owner name/phone), plus the full-chip rule: a
 * scanner typing the whole microchip number opens that patient directly.
 */
export const filterPatients = (patients: readonly Patient[], owners: readonly Owner[], query: string): Patient[] => {
  const needle = query.trim().toLowerCase()
  if (!needle) return [...patients]
  const ownerById = new Map(owners.map((owner) => [owner.id, owner]))
  return patients.filter((patient) => {
    const owner = ownerById.get(patient.ownerId)
    return (
      patient.name.toLowerCase().includes(needle) ||
      patient.mrn.toLowerCase().includes(needle) ||
      (patient.microchip?.toLowerCase().includes(needle) ?? false) ||
      (owner?.name.toLowerCase().includes(needle) ?? false) ||
      (owner?.phone.toLowerCase().includes(needle) ?? false)
    )
  })
}

/** Exact full-chip match (scanner input) — the patient to open immediately. */
export const patientByMicrochip = (patients: readonly Patient[], query: string): Patient | undefined => {
  const chip = query.trim().toLowerCase()
  return chip ? patients.find((patient) => patient.microchip?.toLowerCase() === chip) : undefined
}
