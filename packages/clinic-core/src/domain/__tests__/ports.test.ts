import { describe, expect, it } from 'vitest'
import { createEmptyClinicState } from '../types'
import { isClinicState, parseClinicState } from '../guards'
import { initialSession, reducer, type Store } from '../../store/clinic-reducer'
import type { ReducerPorts } from '../ports'

/**
 * Port-contract tests (Phase 1): fixture guards accept/backfill/reject, and
 * the clinic reducer reads ids and time only through the injected ports —
 * the exact seam the Expo mobile provider uses in Phase 2.
 */

const fakePorts = (ids: string[]): ReducerPorts => {
  let next = 0
  return {
    clock: { now: () => new Date('2026-12-15T10:30:00.000Z') },
    id: { newId: () => ids[next++] ?? `id-${next}` },
  }
}

describe('fixture guards', () => {
  it('backfills missing collections and patient MRNs, rejects corrupt shapes', () => {
    const parsed = parseClinicState({
      clinic: { id: 'c1', name: 'Test', timezone: 'UTC', currency: 'THB', setupComplete: true },
      patients: [{ id: 'p1', ownerId: 'o1', name: 'Milo', species: 'Dog', sex: 'Male', breed: '', birthDate: '', version: 1 }],
    })
    expect(parsed).not.toBeNull()
    expect(parsed?.owners).toEqual([])
    expect(parsed?.patients[0].mrn).toMatch(/^PT-\d{4}-0001$/)
    expect(parseClinicState({ clinic: { id: 'c1' }, patients: 'not-an-array' })).toBeNull()
    expect(isClinicState(null)).toBe(false)
    expect(isClinicState(parsed)).toBe(true)
  })
})

describe('reducer port injection', () => {
  it('mints patient id/audit id/time from the injected ports, not globals', () => {
    const ports = fakePorts(['owner-audit', 'patient-1', 'patient-audit'])
    const store: Store = { data: createEmptyClinicState(() => 'clinic-1'), session: initialSession }
    const withOwner = reducer(store, {
      type: 'ownerCreate',
      owner: { id: 'owner-1', name: 'Ann', phone: '0123' },
    }, ports)
    expect(withOwner.data.audit[0].id).toBe('owner-audit')
    expect(withOwner.data.audit[0].occurredAt).toBe('2026-12-15T10:30:00.000Z')

    const withPatient = reducer(withOwner, {
      type: 'patientCreate',
      ownerId: 'owner-1',
      patient: { name: 'Milo', species: 'Dog', sex: 'Male', breed: '', birthDate: '2024-01-01', allergies: [], medicalAlerts: [] },
    }, ports)
    expect(withPatient.data.patients[0].id).toBe('patient-1')
    expect(withPatient.data.patients[0].mrn).toMatch(/^PT-\d{4}-0001$/)
    expect(withPatient.data.audit[0].id).toBe('patient-audit')
  })

  it('refuses a duplicate microchip on create and update, but allows blank chips', () => {
    const ports = fakePorts([])
    let store: Store = { data: createEmptyClinicState(() => 'clinic-1'), session: initialSession }
    store = reducer(store, { type: 'ownerCreate', owner: { id: 'owner-1', name: 'Ann', phone: '0123' } }, ports)
    const draft = { species: 'Dog' as const, breed: '', sex: 'Male' as const, birthDate: '', allergies: [], medicalAlerts: [] }
    store = reducer(store, { type: 'patientCreate', ownerId: 'owner-1', patient: { ...draft, name: 'Milo', microchip: '900123' } }, ports)
    const second = reducer(store, { type: 'patientCreate', ownerId: 'owner-1', patient: { ...draft, name: 'Luna', microchip: ' 900123 ' } }, ports)
    expect(second.data.patients).toHaveLength(1)
    expect(second.session.lastRejection).toMatchObject({
      code: 'patient.duplicate_microchip',
      message: 'A patient with that microchip number already exists.',
    })
    // Blank chips never collide, and keeping your own chip is not a duplicate.
    const unchipped = reducer(store, { type: 'patientCreate', ownerId: 'owner-1', patient: { ...draft, name: 'Luna', microchip: '' } }, ports)
    expect(unchipped.data.patients).toHaveLength(2)
    expect(unchipped.session.lastRejection).toBeUndefined()
    const lunaId = unchipped.data.patients[1].id
    const stolen = reducer(unchipped, { type: 'patientUpdate', id: lunaId, patch: { microchip: '900123' } }, ports)
    expect(stolen.session.lastRejection).toMatchObject({ code: 'patient.duplicate_microchip' })
    expect(stolen.data.patients[1].microchip).toBe('')
    const ownChip = reducer(store, { type: 'patientUpdate', id: store.data.patients[0].id, patch: { name: 'Milo II', microchip: '900123' } }, ports)
    expect(ownChip.session.lastRejection).toBeUndefined()
    expect(ownChip.data.patients[0].name).toBe('Milo II')
  })

  it('updates an owner with an audit entry, and refuses blank contact fields', () => {
    const ports = fakePorts([])
    let store: Store = { data: createEmptyClinicState(() => 'clinic-1'), session: initialSession }
    store = reducer(store, { type: 'ownerCreate', owner: { id: 'owner-1', name: 'Ann', phone: '0123', email: 'ann@example.com' } }, ports)
    const updated = reducer(store, { type: 'ownerUpdate', id: 'owner-1', patch: { phone: '0899', email: undefined } }, ports)
    expect(updated.session.lastRejection).toBeUndefined()
    expect(updated.data.owners[0]).toMatchObject({ name: 'Ann', phone: '0899', version: 2 })
    expect(updated.data.owners[0].email).toBeUndefined()
    expect(updated.data.audit[0]).toMatchObject({ action: 'owner.update', entityType: 'owner', entityId: 'owner-1' })
    const blankName = reducer(store, { type: 'ownerUpdate', id: 'owner-1', patch: { name: ' ' } }, ports)
    expect(blankName.session.lastRejection).toMatchObject({ code: 'owner.name_required' })
    expect(blankName.data.owners[0].name).toBe('Ann')
    const blankPhone = reducer(store, { type: 'ownerUpdate', id: 'owner-1', patch: { phone: '' } }, ports)
    expect(blankPhone.session.lastRejection).toMatchObject({ code: 'owner.phone_required' })
    const missing = reducer(store, { type: 'ownerUpdate', id: 'gone', patch: { phone: '0899' } }, ports)
    expect(missing.session.lastRejection).toMatchObject({ code: 'owner.not_found' })
  })

  it('stamps rejections from the injected clock', () => {
    const ports = fakePorts([])
    const store: Store = { data: createEmptyClinicState(() => 'clinic-1'), session: initialSession }
    const rejected = reducer(store, {
      type: 'patientCreate',
      ownerId: 'missing',
      patient: { name: 'Milo', species: 'Dog', sex: 'Male', breed: '', birthDate: '', allergies: [], medicalAlerts: [] },
    }, ports)
    expect(rejected.session.lastRejection?.at).toBe('2026-12-15T10:30:00.000Z')
  })
})
