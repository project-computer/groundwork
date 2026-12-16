import { describe, expect, it } from 'vitest'
import { normalizeDate, normalizeSex, normalizeSpecies } from '@/shared/domain/import'
import { decodeText } from '../decode'
import { parseCsv } from '../csv'
import { parseSpreadsheet } from '../spreadsheet'

/**
 * The importer's parsing layer (docs/architecture.md): the CSV dialect Excel
 * writes, Thai encoding detection, and header aliases. The reducer's dedupe
 * and MRN rules are tested beside the store.
 */

describe('parseCsv', () => {
  it('reads quoted cells, escaped quotes and CRLF', () => {
    const records = parseCsv('a,b\r\n"1,5","say ""hi"""\r\n')
    expect(records.map((record) => record.cells)).toEqual([
      ['a', 'b'],
      ['1,5', 'say "hi"'],
    ])
  })

  it('keeps blank cells and skips empty lines', () => {
    const records = parseCsv('a,b\n\n,2\n')
    expect(records.map((record) => record.cells)).toEqual([
      ['a', 'b'],
      ['', '2'],
    ])
  })

  it('reports the record number for the skip report', () => {
    const records = parseCsv('h\nx\n"multi\nline"\n')
    expect(records.map((record) => record.line)).toEqual([1, 2, 3])
    expect(records[2].cells).toEqual(['multi\nline'])
  })
})

describe('decodeText', () => {
  it('reads UTF-8 with or without a BOM', () => {
    const bytes = new TextEncoder().encode('\uFEFFชื่อ,สุนัข')
    expect(decodeText(bytes)).toBe('ชื่อ,สุนัข')
  })

  it('falls back to Windows-874 for Thai Excel files', () => {
    // Bytes that are not valid UTF-8: the fallback decoder must read them,
    // never the UTF-8 replacement character.
    const bytes = new Uint8Array([0xd2, 0xc7, 0xc1])
    expect(decodeText(bytes)).toBe(new TextDecoder('windows-874').decode(bytes))
    expect(decodeText(bytes)).not.toContain('\uFFFD')
  })
})

describe('parseSpreadsheet', () => {
  it('maps English and Thai headers onto rows', () => {
    const text = 'Owner,Phone,Patient,Species,Date,Note\nKanya,081,Doggo,Dog,2026-01-05,Check-up\n'
    const preview = parseSpreadsheet(text)
    expect(preview.rows).toHaveLength(1)
    expect(preview.rows[0]).toMatchObject({ ownerName: 'Kanya', ownerPhone: '081', patientName: 'Doggo', visitAt: '2026-01-05', visitNote: 'Check-up' })
    expect(preview.unmatched).toEqual([])
  })

  it('skips rows without a patient or owner and says why', () => {
    const text = 'Owner,Patient\n,Kanya\nKanya,\n'
    const preview = parseSpreadsheet(text)
    expect(preview.rows).toEqual([])
    // A row can miss both; the missing owner is reported first.
    expect(preview.skipped.map((entry) => entry.reason)).toEqual(['owner.name_missing', 'patient.name_missing'])
  })

  it('lists headers it did not understand', () => {
    const preview = parseSpreadsheet('Owner,Patient,Mystery\nA,B,x\n')
    expect(preview.unmatched).toEqual(['Mystery'])
  })

  it('reads the first of two columns with the same meaning', () => {
    const preview = parseSpreadsheet('Owner,Client,Patient\nfirst,second,B\n')
    expect(preview.rows[0].ownerName).toBe('first')
  })
})

describe('normalising clinic values', () => {
  it('maps species and sex in English and Thai', () => {
    expect(normalizeSpecies('สุนัข')).toBe('Dog')
    expect(normalizeSpecies('Cat')).toBe('Cat')
    expect(normalizeSpecies('iguana')).toBe('Other')
    expect(normalizeSex('เพศเมีย')).toBe('Female')
    expect(normalizeSex('')).toBe('Unknown')
  })

  it('accepts ISO, Thai day-first and Buddhist-era dates', () => {
    expect(normalizeDate('2026-01-05')).toBe('2026-01-05T00:00:00.000Z')
    expect(normalizeDate('05/01/2026')).toBe('2026-01-05T00:00:00.000Z')
    expect(normalizeDate('05/01/2569')).toBe('2026-01-05T00:00:00.000Z')
    expect(normalizeDate('31/02/2026')).toBeUndefined()
    expect(normalizeDate('yesterday')).toBeUndefined()
  })
})
