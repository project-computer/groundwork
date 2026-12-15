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
