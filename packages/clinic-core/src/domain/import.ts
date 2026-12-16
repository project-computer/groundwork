import type { Sex, Species } from './types'

/**
 * Import vocabulary (docs/architecture.md). One spreadsheet row becomes an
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

/** Excel dialect only: quoted commas/escapes, CRLF or LF. */

export interface CsvRecord {
  /** 1-based record number in the file, for the skip report. */
  line: number
  cells: string[]
}

export const parseCsv = (text: string): CsvRecord[] => {
  const records: CsvRecord[] = []
  let cells: string[] = []
  let cell = ''
  let quoted = false
  let line = 1
  let recordLine = 1
  let touched = false

  const endRecord = () => {
    cells.push(cell)
    if (touched || cells.some((value) => value.trim() !== '')) {
      records.push({ line: recordLine, cells })
    }
    cells = []
    cell = ''
    touched = false
    recordLine = line + 1
  }

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (quoted) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          cell += '"'
          index += 1
        } else {
          quoted = false
        }
      } else {
        if (char === '\n') line += 1
        cell += char
      }
      touched = true
      continue
    }
    if (char === '"') {
      quoted = true
      touched = true
    } else if (char === ',') {
      cells.push(cell)
      cell = ''
      touched = true
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[index + 1] === '\n') index += 1
      endRecord()
      line += 1
    } else {
      cell += char
      touched = true
    }
  }
  if (touched || cell !== '' || cells.length > 0) endRecord()
  return records
}

/** Thai Excel writes Windows-874; strict UTF-8 first. */
const stripBom = (text: string): string => (text.startsWith('\uFEFF') ? text.slice(1) : text)

export const decodeText = (bytes: Uint8Array): string => {
  try {
    return stripBom(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  } catch {
    // Invalid bytes become U+FFFD.
    return stripBom(new TextDecoder('windows-874').decode(bytes))
  }
}

/** Unimportable rows are reported, never dropped silently. */

type ImportField =
  | 'ownerName'
  | 'ownerPhone'
  | 'ownerEmail'
  | 'ownerAddress'
  | 'patientName'
  | 'species'
  | 'breed'
  | 'sex'
  | 'birthDate'
  | 'weightKg'
  | 'microchip'
  | 'visitAt'
  | 'visitNote'

const HEADER_ALIASES: Record<ImportField, string[]> = {
  ownerName: ['owner', 'owner name', 'client', 'client name', 'customer', 'เจ้าของ', 'ชื่อเจ้าของ'],
  ownerPhone: ['phone', 'tel', 'telephone', 'mobile', 'owner phone', 'เบอร์โทร', 'เบอร์โทรศัพท์', 'โทร', 'โทรศัพท์'],
  ownerEmail: ['email', 'e-mail', 'อีเมล'],
  ownerAddress: ['address', 'ที่อยู่'],
  patientName: ['patient', 'patient name', 'pet', 'pet name', 'animal', 'animal name', 'ชื่อสัตว์', 'ชื่อสัตว์เลี้ยง', 'สัตว์เลี้ยง'],
  species: ['species', 'animal type', 'type', 'kind', 'ชนิด', 'ชนิดสัตว์', 'ประเภท'],
  breed: ['breed', 'พันธุ์', 'สายพันธุ์'],
  sex: ['sex', 'gender', 'เพศ'],
  birthDate: ['birth date', 'birthday', 'date of birth', 'dob', 'วันเกิด'],
  weightKg: ['weight', 'weight (kg)', 'weight kg', 'น้ำหนัก'],
  microchip: ['microchip', 'microchip number', 'chip', 'ไมโครชิป', 'หมายเลขไมโครชิป'],
  visitAt: ['date', 'visit date', 'visited at', 'appointment date', 'วันที่', 'วันที่มาตรวจ'],
  visitNote: ['note', 'notes', 'complaint', 'chief complaint', 'cc', 'diagnosis', 'symptom', 'อาการ', 'บันทึก', 'การวินิจฉัย'],
}

const normalizeHeader = (header: string): string => header.trim().toLowerCase().replace(/\s+/g, ' ').replace(/:$/, '')

export interface SpreadsheetPreview {
  rows: ImportRow[]
  skipped: ImportSkipped[]
  headers: string[]
  unmatched: string[]
}

export const parseSpreadsheet = (text: string): SpreadsheetPreview => {
  const records = parseCsv(text)
  if (records.length === 0) return { rows: [], skipped: [], headers: [], unmatched: [] }
  const [headerRecord, ...bodyRecords] = records
  const headers = headerRecord.cells.map((cell) => cell.trim())
  const columnField: Array<ImportField | null> = headers.map((header) => {
    const normalized = normalizeHeader(header)
    const match = (Object.keys(HEADER_ALIASES) as ImportField[]).find((field) => HEADER_ALIASES[field].includes(normalized))
    return match ?? null
  })
  // First column for a field wins.
  const seen = new Set<ImportField>()
  const columns = columnField.map((field) => {
    if (!field) return null
    if (seen.has(field)) return null
    seen.add(field)
    return field
  })
  const unmatched = headers.filter((_, index) => columnField[index] === null)

  const rows: ImportRow[] = []
  const skipped: ImportSkipped[] = []
  for (const record of bodyRecords) {
    const value = (field: ImportField): string | undefined => {
      const index = columns.indexOf(field)
      const cell = index === -1 ? '' : (record.cells[index] ?? '').trim()
      return cell === '' ? undefined : cell
    }
    const row: ImportRow = {
      line: record.line,
      ownerName: value('ownerName') ?? '',
      ownerPhone: value('ownerPhone') ?? '',
      ownerEmail: value('ownerEmail'),
      ownerAddress: value('ownerAddress'),
      patientName: value('patientName') ?? '',
      species: value('species'),
      breed: value('breed'),
      sex: value('sex'),
      birthDate: value('birthDate'),
      weightKg: value('weightKg'),
      microchip: value('microchip'),
      visitAt: value('visitAt'),
      visitNote: value('visitNote'),
    }
    if (!row.patientName) {
      skipped.push({ line: record.line, reason: 'patient.name_missing' })
      continue
    }
    if (!row.ownerName) {
      skipped.push({ line: record.line, reason: 'owner.name_missing' })
      continue
    }
    rows.push(row)
  }
  return { rows, skipped, headers, unmatched }
}
