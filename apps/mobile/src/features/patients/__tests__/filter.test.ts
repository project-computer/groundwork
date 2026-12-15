import { describe, expect, it } from '@jest/globals'
import type { Owner, Patient } from '@clinic-core/domain/types'
import { filterPatients, patientByMicrochip } from '../filter'

const owners: Owner[] = [
  { id: 'o-1', name: 'Kanya', phone: '0810000000', version: 1 },
  { id: 'o-2', name: 'Somchai', phone: '0820000000', version: 1 },
]

const patient = (over: Partial<Patient>): Patient => ({
  id: 'p-1',
  ownerId: 'o-1',
  mrn: 'PT-2026-0001',
  name: 'Moo Daeng',
  species: 'Dog',
  breed: 'Thai Ridgeback',
  sex: 'Male',
  birthDate: '2021-03-12',
  allergies: [],
  medicalAlerts: [],
  version: 1,
  ...over,
})

describe('filterPatients', () => {
  const patients = [
    patient({}),
    patient({ id: 'p-2', ownerId: 'o-2', mrn: 'PT-2026-0002', name: 'Nong Som', species: 'Cat', sex: 'Female', microchip: '900123000456789' }),
  ]

  it('filters by partial microchip like desktop search', () => {
    expect(filterPatients(patients, owners, '900123').map((p) => p.id)).toEqual(['p-2'])
  })

  it('finds the patient for a full-chip scan', () => {
    expect(patientByMicrochip(patients, '900123000456789')?.id).toBe('p-2')
    expect(patientByMicrochip(patients, '900123')).toBeUndefined()
  })

  it('matches owner phone and name', () => {
    expect(filterPatients(patients, owners, '0820').map((p) => p.id)).toEqual(['p-2'])
    expect(filterPatients(patients, owners, 'kanya').map((p) => p.id)).toEqual(['p-1'])
  })

  it('returns everyone for an empty query', () => {
    expect(filterPatients(patients, owners, '  ')).toHaveLength(2)
  })
})
