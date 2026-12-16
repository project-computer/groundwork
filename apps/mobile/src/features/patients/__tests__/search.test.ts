import { createEmptyClinicState, type ClinicState } from '@groundwork/clinic-core'
import { searchPatients } from '../search'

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

describe('searchPatients (web predicate parity)', () => {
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

  it('quick-opens only on a full-chip exact match (case-insensitive)', () => {
    const data = fixture()
    expect(searchPatients(data, '999000111222333').quickOpenId).toBe('p1')
    expect(searchPatients(data, ' 999000111222333 ').quickOpenId).toBe('p1')
    expect(searchPatients(data, '999000111222').quickOpenId).toBeUndefined()
    expect(searchPatients(data, 'milo').quickOpenId).toBeUndefined()
  })

  it('sorts by name', () => {
    const names = searchPatients(fixture(), '').results.map((p) => p.name)
    expect(names).toEqual(['Luna', 'Milo'])
  })
})
