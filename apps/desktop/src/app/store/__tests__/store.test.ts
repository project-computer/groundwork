import { describe, expect, it } from 'vitest'
import { createEmptyClinicState, newVisit, type ClinicState } from '@/shared/domain/types'
import { initialSession, reducer, type Store } from '../store'
import { apptDay } from '@/shared/lib/schedule'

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
    const store = reducer(baseStore(), { type: 'visitPatch', visitId: 'missing', patch: { cc: 'x' } })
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
  it('starts an encounter, patches sections, and stays editable', () => {
    const store = withPatient()
    const visit = newVisit('v-1', 'p-1', '2026-12-07T09:00:00Z')
    let next = reducer(store, { type: 'visitStart', visit })
    expect(next.data.visits[0].openedAt).toBe(visit.openedAt)

    next = reducer(next, { type: 'visitPatch', visitId: 'v-1', patch: { cc: 'Vomiting for 2 days' } })
    expect(next.data.visits[0].cc).toBe('Vomiting for 2 days')

    // Corrections happen in place — no locked state exists.
    next = reducer(next, { type: 'visitPatch', visitId: 'v-1', patch: { cc: 'Vomiting for 3 days' } })
    expect(next.data.visits[0].cc).toBe('Vomiting for 3 days')
    expect(next.session.lastRejection).toBeUndefined()
  })

  it('removes a visit and its attachments on discard, sending the patient back to the queue', () => {
    let store = withPatient()
    store = reducer(store, {
      type: 'bookAppointment',
      appointment: { patientId: 'p-1', startsAt: '2026-12-08T10:00:00+07:00', durationMin: 30, reason: 'Check-up', vetName: 'Dr. Pim' },
    })
    const appointmentId = store.data.appointments[0].id
    store = reducer(store, { type: 'startEncounter', appointmentId })
    store = reducer(store, {
      type: 'attachmentAdd',
      attachment: { id: 'att-1', patientId: 'p-1', visitId: store.session.visitId!, kind: 'photo', caption: '', mime: 'image/jpeg', bytes: 10, storage: 'local-idb', createdAt: '2026-12-07T09:00:00Z' },
    })
    const next = reducer(store, { type: 'visitDiscard', visitId: store.session.visitId! })
    expect(next.data.visits).toHaveLength(0)
    expect(next.data.attachments).toHaveLength(0)
    expect(next.data.appointments.find((a) => a.id === appointmentId)?.status).toBe('checked_in')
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
    expect(visit.appointmentId).toBe(store.data.appointments[0].id)
    expect(store.data.appointments[0].status).toBe('in_consult')
    // The calendar's Start lands the clinic in the encounter page.
    expect(store.session.view).toBe('visits')
    expect(store.session.visitId).toBe(visit.id)
  })

  it('lets the day board complete an in-consult appointment', () => {
    let store = withPatient()
    store = reducer(store, {
      type: 'bookAppointment',
      appointment: { patientId: 'p-1', startsAt: '2026-12-08T10:00:00+07:00', durationMin: 30, reason: 'Check-up', vetName: 'Dr. Pim' },
    })
    const appointmentId = store.data.appointments[0].id
    store = reducer(store, { type: 'startEncounter', appointmentId })
    store = reducer(store, { type: 'setAppointmentStatus', id: appointmentId, status: 'completed' })
    expect(store.data.appointments.find((a) => a.id === appointmentId)?.status).toBe('completed')
    // The encounter record itself stays editable.
    const edited = reducer(store, { type: 'visitPatch', visitId: store.session.visitId!, patch: { cc: 'Late note' } })
    expect(edited.data.visits[0].cc).toBe('Late note')
  })

  it('sends the patient back to the queue when a visit is discarded', () => {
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
    // Legal lifecycle path to completed (booked → completed directly is refused, BUG-14).
    store = reducer(store, { type: 'setAppointmentStatus', id, status: 'checked_in' })
    store = reducer(store, { type: 'setAppointmentStatus', id, status: 'in_consult' })
    store = reducer(store, { type: 'setAppointmentStatus', id, status: 'completed' })
    const blocked = reducer(store, { type: 'rescheduleAppointment', id, startsAt: '2026-12-09T10:00:00+07:00' })
    expect(blocked.session.lastRejection).toMatchObject({ code: 'appointment.not_reschedulable' })
  })
})

describe('reducer invariants (QA BUG-14/13/12)', () => {
  const patientDraft = {
    name: 'New Cat', species: 'Cat' as const, breed: '', sex: 'Female' as const,
    birthDate: '', weightKg: '', microchip: '', allergies: [] as never[], medicalAlerts: [] as never[],
  }

  it('refuses a duplicate MRN, duplicate id and blank patient name', () => {
    const store = withPatient()
    const existingMrn = store.data.patients[0].mrn
    const dupMrn = reducer(store, { type: 'patientCreate', ownerId: 'o-1', patient: { ...patientDraft, mrn: existingMrn } })
    expect(dupMrn.session.lastRejection).toMatchObject({ code: 'patient.duplicate_mrn' })
    expect(dupMrn.data.patients).toHaveLength(1)
    const dupId = reducer(store, { type: 'patientCreate', ownerId: 'o-1', patient: { ...patientDraft, id: 'p-1' } })
    expect(dupId.session.lastRejection).toMatchObject({ code: 'patient.duplicate_id' })
    const blank = reducer(store, { type: 'patientCreate', ownerId: 'o-1', patient: { ...patientDraft, name: '  ' } })
    expect(blank.session.lastRejection).toMatchObject({ code: 'patient.name_required' })
    const blankUpdate = reducer(store, { type: 'patientUpdate', id: 'p-1', patch: { name: '' } })
    expect(blankUpdate.session.lastRejection).toMatchObject({ code: 'patient.name_required' })
  })

  it('refuses a duplicate microchip number on create and update', () => {
    const store = withPatient()
    const chip = '900123000456789'
    const blankUpdate = reducer(store, { type: 'patientUpdate', id: 'p-1', patch: { microchip: chip } })
    expect(blankUpdate.session.lastRejection).toBeUndefined()
    const dupCreate = reducer(blankUpdate, {
      type: 'patientCreate',
      ownerId: 'o-1',
      patient: { name: 'Second', species: 'Cat', breed: '', sex: 'Female', birthDate: '', microchip: chip },
    })
    expect(dupCreate.session.lastRejection).toMatchObject({
      code: 'patient.duplicate_microchip',
      message: 'A patient with that microchip number already exists.',
    })
    expect(dupCreate.data.patients).toHaveLength(1)
    const noChip = reducer(blankUpdate, {
      type: 'patientCreate',
      ownerId: 'o-1',
      patient: { name: 'Second', species: 'Cat', breed: '', sex: 'Female', birthDate: '' },
    })
    expect(noChip.session.lastRejection).toBeUndefined()
    const steal = reducer(noChip, { type: 'patientUpdate', id: noChip.data.patients[1].id, patch: { microchip: chip } })
    expect(steal.session.lastRejection).toMatchObject({ code: 'patient.duplicate_microchip' })
  })

  it('refuses illegal appointment status jumps but allows checked-in exits', () => {
    let store = withPatient()
    store = reducer(store, {
      type: 'bookAppointment',
      appointment: { patientId: 'p-1', startsAt: '2026-12-08T10:00:00+07:00', durationMin: 30, reason: '', vetName: '' },
    })
    const id = store.data.appointments[0].id
    const jump = reducer(store, { type: 'setAppointmentStatus', id, status: 'completed' })
    expect(jump.session.lastRejection).toMatchObject({ code: 'appointment.invalid_transition' })
    expect(jump.data.appointments[0].status).toBe('booked')
    const checkedIn = reducer(store, { type: 'setAppointmentStatus', id, status: 'checked_in' })
    const cancelled = reducer(checkedIn, { type: 'setAppointmentStatus', id, status: 'cancelled' })
    expect(cancelled.session.lastRejection).toBeUndefined()
    expect(cancelled.data.appointments[0].status).toBe('cancelled')
    const revive = reducer(cancelled, { type: 'setAppointmentStatus', id, status: 'booked' })
    expect(revive.session.lastRejection).toMatchObject({ code: 'appointment.invalid_transition' })
  })

  it('stamps walk-ins in clinic time so they bucket on the clinic day', () => {
    const next = reducer(withPatient(), { type: 'walkIn', patientId: 'p-1', reason: 'Nail trim' })
    const walkIn = next.data.appointments[0]
    expect(walkIn.startsAt).toMatch(/\+07:00$/)
    expect(apptDay(walkIn.startsAt)).toBe(apptDay(new Date().toISOString()))
  })

  it('forgetting a changed sync server resets version and dirty (BUG-12)', () => {
    const store = withPatient()
    store.session = {
      ...store.session,
      syncConfig: { url: 'http://a.test', deviceName: 'Front desk' },
      syncStatus: 'synced',
      serverVersion: 2,
      syncDirty: false,
    }
    const changed = reducer(store, { type: 'syncConfigure', url: 'http://b.test', deviceName: 'Front desk' })
    expect(changed.session.serverVersion).toBeUndefined()
    expect(changed.session.syncDirty).toBe(true)
    const sameServer = reducer(store, { type: 'syncConfigure', url: 'http://a.test', deviceName: 'Renamed' })
    expect(sameServer.session.serverVersion).toBe(2)
    expect(sameServer.session.syncDirty).toBe(false)
  })
})

describe('session patch', () => {
  it('does not dirty the store when patching with identical values', () => {
    const store = baseStore()
    const next = reducer(store, { type: 'session', patch: { view: initialSession.view } })
    expect(next).toBe(store)
  })
})
