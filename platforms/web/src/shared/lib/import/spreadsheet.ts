import type { ImportRow, ImportSkipped } from '@/shared/domain/import'
import { parseCsv } from './csv'

/**
 * Maps a clinic spreadsheet onto ImportRows (docs/BACKEND.md B2). Headers are
 * matched by alias in English and Thai, case-insensitively. Every row that
 * cannot be imported is reported with a reason code, never dropped silently.
 */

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
  /** Header text of every column, in file order. */
  headers: string[]
  /** Columns whose header matched nothing (shown to the clinic). */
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
  // The first column for a field wins; a repeated header is reported, not read twice.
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
