import type { Sex, Species } from './types'

/**
 * Import vocabulary (docs/BACKEND.md B2). One spreadsheet row becomes an
 * Owner (matched by phone), a Patient, and — when the row has a date and a
 * note — one Visit. The parsing modules produce `ImportRow`s; the reducer
 * owns dedupe, MRN sequencing and the single audited commit.
 */

export interface ImportRow {
  /** Record number in the source file, for the skip report. */
  line?: number
  ownerName: string
  ownerPhone: string
  ownerEmail?: string
  ownerAddress?: string
  patientName: string
  /** Raw text from the file; the reducer normalises it. */
  species?: string
  breed?: string
  sex?: string
  birthDate?: string
  weightKg?: string
  microchip?: string
  /** Raw visit date and note; both are needed for a Visit. */
  visitAt?: string
  visitNote?: string
}

export interface ImportSkipped {
  line?: number
  reason: string
}

/** What an import did, shown by the panel and kept in the session. */
export interface ImportReport {
  ownersAdded: number
  patientsAdded: number
  /** Rows whose patient already existed locally. */
  patientsSkipped: number
  visitsAdded: number
  /** Visit rows skipped because the same visit (day + note) already existed. */
  visitsSkipped: number
  /** Records in an imported VetCare file that were kept as they were locally. */
  recordsKept: number
  skipped: ImportSkipped[]
}

const SPECIES_WORDS: Record<string, Species> = {
  dog: 'Dog',
  canine: 'Dog',
  สุนัข: 'Dog',
  หมา: 'Dog',
  cat: 'Cat',
  feline: 'Cat',
  แมว: 'Cat',
  rabbit: 'Rabbit',
  กระต่าย: 'Rabbit',
  bird: 'Bird',
  avian: 'Bird',
  นก: 'Bird',
}

/** Free text from a clinic's spreadsheet → the domain enum. Unknown species
 * are kept as `Other` rather than rejected: the record still matters. */
export const normalizeSpecies = (raw?: string): Species => {
  const text = raw?.trim().toLowerCase()
  return (text && SPECIES_WORDS[text]) || 'Other'
}

const SEX_WORDS: Record<string, Sex> = {
  m: 'Male',
  male: 'Male',
  ผู้: 'Male',
  เพศผู้: 'Male',
  f: 'Female',
  female: 'Female',
  เมีย: 'Female',
  เพศเมีย: 'Female',
  'male (neutered)': 'Male (neutered)',
  neutered: 'Male (neutered)',
  'female (spayed)': 'Female (spayed)',
  spayed: 'Female (spayed)',
}

export const normalizeSex = (raw?: string): Sex => {
  const text = raw?.trim().toLowerCase()
  return (text && SEX_WORDS[text]) || 'Unknown'
}

/**
 * A date typed by a clinic: `YYYY-MM-DD`, `DD/MM/YYYY` (Thai convention),
 * dots or dashes, and Buddhist-era years (2569 → 2026). Returns a UTC
 * timestamp at midnight, or undefined when it is not a real date.
 */
export const normalizeDate = (raw?: string): string | undefined => {
  const text = raw?.trim()
  if (!text) return undefined
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text)
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(text)
  let year: number
  let month: number
  let day: number
  if (iso) {
    year = Number(iso[1])
    month = Number(iso[2])
    day = Number(iso[3])
  } else if (dmy) {
    day = Number(dmy[1])
    month = Number(dmy[2])
    year = Number(dmy[3])
  } else {
    return undefined
  }
  if (year > 2400) year -= 543
  if (year < 1900 || month < 1 || month > 12 || day < 1 || day > 31) return undefined
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return undefined
  return date.toISOString()
}
