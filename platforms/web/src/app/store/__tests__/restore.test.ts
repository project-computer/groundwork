import { describe, expect, it } from 'vitest'
import { createEmptyClinicState, newVisit } from '@/shared/domain/types'
import { initialSession, reducer, type Store } from '../store'

/**
 * The restore path (docs/BACKEND.md B1.1): a verified backup replaces the
 * document in one reducer step and is itself recorded in the audit trail.
 */

const baseStore = (): Store => ({ data: createEmptyClinicState(), session: { ...initialSession } })

const restoredDocument = () => {
  const state = createEmptyClinicState()
  state.clinic = { ...state.clinic, name: 'Restored Clinic', setupComplete: true }
  state.patients = [
    {
      id: 'p-1',
      ownerId: 'o-1',
      mrn: `PT-${new Date().getFullYear()}-0007`,
      name: 'Moo Daeng',
      species: 'Dog',
      breed: '',
      sex: 'Male',
      birthDate: '2021-03-12',
      allergies: [],
      medicalAlerts: [],
      version: 1,
    },
  ]
  state.visits = [newVisit('v-1', 'p-1', '2026-12-07T09:00:00.000Z')]
  state.audit = [{ id: 'old-event', occurredAt: '2026-12-01T00:00:00.000Z', action: 'patient.create', entityType: 'patient', entityId: 'p-1', summary: 'Registered patient Moo Daeng.' }]
  return state
}

describe('restore', () => {
  it('replaces the document and records the restore in the audit trail', () => {
    const store = baseStore()
    store.data.patients = []
    const next = reducer(store, { type: 'restore', data: restoredDocument() })
    expect(next.data.patients.map((patient) => patient.id)).toEqual(['p-1'])
    expect(next.data.visits[0].id).toBe('v-1')
    expect(next.data.audit[0].action).toBe('data.restore')
    expect(next.data.audit[0].summary).toContain('1 patients')
    // The restored document keeps its own history, newest event first.
    expect(next.data.audit[1].id).toBe('old-event')
  })

  it('marks the restored document dirty so it is pushed, never reported up-to-date (BUG-01)', () => {
    const store = baseStore()
    store.session = { ...store.session, syncStatus: 'synced', serverVersion: 2, syncDirty: false }
    const next = reducer(store, { type: 'restore', data: restoredDocument() })
    expect(next.session.syncDirty).toBe(true)
  })

  it('leaves no open view pointing at an id the backup may not have', () => {
    const store = baseStore()
    store.session = { ...store.session, view: 'visits', visitId: 'gone', patientId: 'gone', profileTab: 'history' }
    const next = reducer(store, { type: 'restore', data: restoredDocument() })
    expect(next.session.view).toBe('patients')
    expect(next.session.visitId).toBeUndefined()
    expect(next.session.patientId).toBeUndefined()
    expect(next.session.profileTab).toBeUndefined()
  })
})
