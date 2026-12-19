import { describe, expect, it } from 'vitest'
import { formatMrn, matchesPatientSearch } from '../patient'

describe('formatMrn', () => {
  it('pads the sequence to four digits', () => {
    expect(formatMrn(2026, 42)).toBe('PT-2026-0042')
    expect(formatMrn(2026, 12345)).toBe('PT-2026-12345')
  })
})

describe('matchesPatientSearch', () => {
  const patient = { name: 'Mochi', mrn: 'PT-2026-0042', ownerName: 'Somchai' }

  it('matches name, MRN and owner', () => {
    expect(matchesPatientSearch(patient, 'moc')).toBe(true)
    expect(matchesPatientSearch(patient, '0042')).toBe(true)
    expect(matchesPatientSearch(patient, 'somchai')).toBe(true)
  })

  it('is case-insensitive and treats an empty query as everything', () => {
    expect(matchesPatientSearch(patient, 'MOCHI')).toBe(true)
    expect(matchesPatientSearch(patient, '   ')).toBe(true)
    expect(matchesPatientSearch(patient, 'dog')).toBe(false)
  })
})
