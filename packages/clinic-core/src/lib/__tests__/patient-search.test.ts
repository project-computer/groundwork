import { describe, expect, it } from 'vitest'
import { createEmptyClinicState, type ClinicState } from '../../domain/types'
import { findPatientByFullMicrochip, matchesPatientSearch, searchPatients } from '../patient-search'

const fixture = (): ClinicState => {
  const base = createEmptyClinicState(() => 'clinic-1')
  return {
    ...base,
    owners: [
      { id: 'o1', name: 'Ann Lee', phone: '081-111', version: 1 },
      { id: 'o2', name: 'Bob Ray', phone: '082-222', version: 1 },
    ],
    patients: [
      { id: 'p1', ownerId: 'o1', mrn: 'PT-2026-0001', name: 'Milo', species: 'Dog', breed: '', sex: 'Male', birthDate: '2024-01-01', microchip: '999000111222333', allergies: [], medicalAlerts: [], version: 1 },
      { id: 'p2', ownerId: 'o2', mrn: 'PT-2026-0002', name: 'Luna', species: 'Cat', breed: '', sex: 'Female', birthDate: '2023-05-01', allergies: [], medicalAlerts: [], version: 1 },
    ],
  }
}

describe('searchPatients (shared desktop/mobile predicate)', () => {
  it('matches name, MRN, owner name/phone, and microchip substrings', () => {
    const data = fixture()
    expect(searchPatients(data, 'mil').results.map((p) => p.id)).toEqual(['p1'])
    expect(searchPatients(data, 'pt-2026-0002').results.map((p) => p.id)).toEqual(['p2'])
    expect(searchPatients(data, 'bob').results.map((p) => p.id)).toEqual(['p2'])
    expect(searchPatients(data, '082-2').results.map((p) => p.id)).toEqual(['p2'])
    expect(searchPatients(data, '000111').results.map((p) => p.id)).toEqual(['p1'])
    expect(searchPatients(data, '').results).toHaveLength(2)
    expect(searchPatients(data, 'zzz').results).toEqual([])
  })

  it('is case-insensitive and trims the query', () => {
    const data = fixture()
    expect(searchPatients(data, '  MILO ').results.map((p) => p.id)).toEqual(['p1'])
    expect(searchPatients(data, 'PT-2026-0001').results.map((p) => p.id)).toEqual(['p1'])
  })

  it('quick-opens only on a full-chip exact match (case-insensitive)', () => {
    const data = fixture()
    expect(searchPatients(data, '999000111222333').quickOpenId).toBe('p1')
    expect(searchPatients(data, ' 999000111222333 ').quickOpenId).toBe('p1')
    expect(searchPatients(data, '999000111222').quickOpenId).toBeUndefined()
    expect(searchPatients(data, 'milo').quickOpenId).toBeUndefined()
    expect(searchPatients(data, '').quickOpenId).toBeUndefined()
  })

  it('sorts by name', () => {
    const names = searchPatients(fixture(), '').results.map((p) => p.name)
    expect(names).toEqual(['Luna', 'Milo'])
  })
})

describe('matchesPatientSearch / findPatientByFullMicrochip', () => {
  it('matches every patient on an empty query', () => {
    const data = fixture()
    const [p1] = data.patients
    expect(matchesPatientSearch(p1, data.owners[0], '')).toBe(true)
    expect(matchesPatientSearch(p1, undefined, '  ')).toBe(true)
  })

  it('falls back gracefully when the owner or microchip is missing', () => {
    const data = fixture()
    const orphan = { ...data.patients[1], ownerId: 'missing' }
    expect(matchesPatientSearch(orphan, undefined, 'luna')).toBe(true)
    expect(matchesPatientSearch(orphan, undefined, 'bob')).toBe(false)
    expect(findPatientByFullMicrochip(data.patients, '')).toBeUndefined()
    expect(findPatientByFullMicrochip(data.patients, '999000111222333')?.id).toBe('p1')
  })
})
