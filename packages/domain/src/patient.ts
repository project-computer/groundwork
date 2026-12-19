export const PATIENT_SPECIES = [
  'dog',
  'cat',
  'bird',
  'rabbit',
  'reptile',
  'other',
] as const

export type Species = (typeof PATIENT_SPECIES)[number]

/** `PT-2026-0042`: unique, human readable, sequenced per year. */
export const formatMrn = (year: number, sequence: number): string =>
  `PT-${year}-${String(sequence).padStart(4, '0')}`

export type PatientSearchFields = {
  name: string
  mrn: string
  ownerName: string
}

export const matchesPatientSearch = (
  patient: PatientSearchFields,
  query: string,
): boolean => {
  const needle = query.trim().toLowerCase()
  if (needle.length === 0) return true
  return [patient.name, patient.mrn, patient.ownerName].some((value) =>
    value.toLowerCase().includes(needle),
  )
}
