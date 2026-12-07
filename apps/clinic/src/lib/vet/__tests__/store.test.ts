import { describe, expect, it } from 'vitest'
import { createEmptyClinicState, newVisit, type ClinicState } from '../types'
import { initialSession, reducer, type Store } from '../store'

/**
 * Reducer tests for the P0 write paths: registration (owner + patient +
 * MRN), the visit lifecycle (draft → patch → finalize, with immutability
 * after finalization), the appointment flow (book → check in → start →
 * finalize-completes) and attachments (dedupe by content hash).
 */

const baseStore = (data?: Partial<ClinicState>): Store => ({
  data: { ...createEmptyClinicState(), ...data },
  session: { ...initialSession },
})

const clinicReady = () => {
  const store = baseStore()
  store.data.clinic = { ...store.data.clinic, name: 'Test Clinic', setupComplete: true }
  return store
}

const withOwner = () => {
  const store = clinicReady()
  store.data.owners = [{ id: 'o-1', name: 'Kanya', phone: '0810000000', version: 1 }]
  return store
}

const withPatient = () => {
  const store = withOwner()
  store.data.patients = [
    {
      id: 'p-1',
      ownerId: 'o-1',
      mrn: `PT-${new Date().getFullYear()}-0001`,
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
  return store
}

describe('clinicUpdate', () => {
  it('completes first run when the identity is saved', () => {
    const next = reducer(baseStore(), { type: 'clinicUpdate', patch: { name: 'Baan Sathorn', setupComplete: true } })
    expect(next.data.clinic.name).toBe('Baan Sathorn')
    expect(next.data.clinic.setupComplete).toBe(true)
  })

  it('audits the change and clears a pending rejection', () => {
    const store = reducer(baseStore(), { type: 'visitFinalize', visitId: 'missing' })
    expect(store.session.lastRejection).toBeDefined()
    const next = reducer(store, { type: 'clinicUpdate', patch: { phone: '02' } })
    expect(next.session.lastRejection).toBeUndefined()
    expect(next.data.audit[0].action).toBe('clinic.update')
  })
})

describe('patientCreate', () => {
  it('rejects an unknown owner', () => {
    const next = reducer(clinicReady(), {
      type: 'patientCreate',
      ownerId: 'ghost',
      patient: { name: 'Moo Daeng', species: 'Dog', breed: '', sex: 'Male', birthDate: '' },
    })
    expect(next.data.patients).toHaveLength(0)
    expect(next.session.lastRejection).toMatchObject({ code: 'owner.not_found' })
  })

  it('assigns sequential MRNs for the year', () => {
    let store = withOwner()
    const year = new Date().getFullYear()
    store = reducer(store, { type: 'patientCreate', ownerId: 'o-1', patient: { name: 'A', species: 'Cat', breed: '', sex: 'Female', birthDate: '' } })
    store = reducer(store, { type: 'patientCreate', ownerId: 'o-1', patient: { name: 'B', species: 'Dog', breed: '', sex: 'Male', birthDate: '' } })
    expect(store.data.patients.map((p) => p.mrn)).toEqual([`PT-${year}-0001`, `PT-${year}-0002`])
  })
})

describe('visit lifecycle', () => {
  it('starts a draft, patches sections, and never touches finalized records', () => {
    const store = withPatient()
    const visit = newVisit('v-1', 'p-1', '2026-12-07T09:00:00Z')
    let next = reducer(store, { type: 'visitStart', visit })
    expect(next.data.visits[0].status).toBe('draft')

    next = reducer(next, { type: 'visitPatch', visitId: 'v-1', patch: { cc: 'Vomiting for 2 days' } })
    expect(next.data.visits[0].cc).toBe('Vomiting for 2 days')

    next = reducer(next, { type: 'visitFinalize', visitId: 'v-1' })
    expect(next.data.visits[0].status).toBe('finalized')
    expect(next.data.visits[0].finalizedAt).toBeDefined()

    const blocked = reducer(next, { type: 'visitPatch', visitId: 'v-1', patch: { cc: 'rewrite history' } })
    expect(blocked.data.visits[0].cc).toBe('Vomiting for 2 days')
    expect(blocked.session.lastRejection).toMatchObject({ code: 'visit.finalized_readonly' })

    const secondFinalize = reducer(next, { type: 'visitFinalize', visitId: 'v-1' })
    expect(secondFinalize.session.lastRejection).toMatchObject({ code: 'visit.already_finalized' })

    const discarded = reducer(next, { type: 'visitDiscard', visitId: 'v-1' })
    expect(discarded.data.visits).toHaveLength(1)
    expect(discarded.session.lastRejection).toMatchObject({ code: 'visit.finalized_readonly' })
  })

  it('removes a draft and its attachments on discard', () => {
    let store = withPatient()
    store = reducer(store, { type: 'visitStart', visit: newVisit('v-1', 'p-1', '2026-12-07T09:00:00Z') })
    store = reducer(store, {
      type: 'attachmentAdd',
      attachment: { id: 'att-1', patientId: 'p-1', visitId: 'v-1', kind: 'photo', caption: '', mime: 'image/jpeg', bytes: 10, storage: 'local-idb', createdAt: '2026-12-07T09:00:00Z' },
    })
    const next = reducer(store, { type: 'visitDiscard', visitId: 'v-1' })
    expect(next.data.visits).toHaveLength(0)
    expect(next.data.attachments).toHaveLength(0)
  })

  it('dedupes attachments by content hash per patient', () => {
    let store = withPatient()
    const attachment = {
      id: 'att-1',
      patientId: 'p-1',
      kind: 'photo' as const,
      caption: '',
      mime: 'image/jpeg',
      bytes: 10,
      storage: 'local-idb' as const,
      contentHash: 'abc123',
      createdAt: '2026-12-07T09:00:00Z',
    }
    store = reducer(store, { type: 'attachmentAdd', attachment })
    const retry = reducer(store, { type: 'attachmentAdd', attachment: { ...attachment, id: 'att-2' } })
    expect(retry.data.attachments).toHaveLength(1)
    expect(retry.session.lastRejection).toMatchObject({ code: 'attachment.duplicate' })
  })
})

describe('appointment flow', () => {
  it('books, checks in, starts the encounter and lands in it', () => {
    let store = withPatient()
    store = reducer(store, {
      type: 'bookAppointment',
      appointment: { patientId: 'p-1', startsAt: '2026-12-08T10:00:00+07:00', durationMin: 30, reason: 'Check-up', vetName: 'Dr. Pim' },
    })
    expect(store.data.appointments[0].status).toBe('booked')

    store = reducer(store, { type: 'setAppointmentStatus', id: store.data.appointments[0].id, status: 'checked_in' })
    store = reducer(store, { type: 'startEncounter', appointmentId: store.data.appointments[0].id })

    const visit = store.data.visits[0]
    expect(visit.status).toBe('draft')
    expect(visit.appointmentId).toBe(store.data.appointments[0].id)
    expect(store.data.appointments[0].status).toBe('in_consult')
    // The calendar's Start lands the clinic in the encounter page.
    expect(store.session.view).toBe('visits')
    expect(store.session.visitId).toBe(visit.id)
  })

  it('completes the appointment when the visit is finalized', () => {
    let store = withPatient()
    store = reducer(store, {
      type: 'bookAppointment',
      appointment: { patientId: 'p-1', startsAt: '2026-12-08T10:00:00+07:00', durationMin: 30, reason: 'Check-up', vetName: 'Dr. Pim' },
    })
    const appointmentId = store.data.appointments[0].id
    store = reducer(store, { type: 'startEncounter', appointmentId })
    store = reducer(store, { type: 'visitFinalize', visitId: store.session.visitId! })
    expect(store.data.appointments.find((a) => a.id === appointmentId)?.status).toBe('completed')
  })

  it('sends the patient back to the queue when a draft is discarded', () => {
    let store = withPatient()
    store = reducer(store, {
      type: 'bookAppointment',
      appointment: { patientId: 'p-1', startsAt: '2026-12-08T10:00:00+07:00', durationMin: 30, reason: 'Check-up', vetName: '' },
    })
    const appointmentId = store.data.appointments[0].id
    store = reducer(store, { type: 'startEncounter', appointmentId })
    store = reducer(store, { type: 'visitDiscard', visitId: store.session.visitId! })
    expect(store.data.appointments.find((a) => a.id === appointmentId)?.status).toBe('checked_in')
    expect(store.data.visits).toHaveLength(0)
  })

  it('adds walk-ins straight to the waiting queue', () => {
    const next = reducer(withPatient(), { type: 'walkIn', patientId: 'p-1', reason: 'Nail trim' })
    expect(next.data.appointments[0].status).toBe('checked_in')
    expect(next.data.appointments[0].reason).toBe('Nail trim')
  })

  it('refuses to reschedule a completed appointment', () => {
    let store = withPatient()
    store = reducer(store, {
      type: 'bookAppointment',
      appointment: { patientId: 'p-1', startsAt: '2026-12-08T10:00:00+07:00', durationMin: 30, reason: '', vetName: '' },
    })
    const id = store.data.appointments[0].id
    store = reducer(store, { type: 'setAppointmentStatus', id, status: 'completed' })
    const blocked = reducer(store, { type: 'rescheduleAppointment', id, startsAt: '2026-12-09T10:00:00+07:00' })
    expect(blocked.session.lastRejection).toMatchObject({ code: 'appointment.not_reschedulable' })
  })
})

describe('session patch', () => {
  it('does not dirty the store when patching with identical values', () => {
    const store = baseStore()
    const next = reducer(store, { type: 'session', patch: { view: initialSession.view } })
    expect(next).toBe(store)
  })
})
