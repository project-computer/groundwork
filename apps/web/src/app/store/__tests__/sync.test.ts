import { describe, expect, it } from 'vitest'
import { applyPullResponse } from '@clinic-core/sync/apply-pull'
import { clinicMutations, isUuid, snapshotMutations } from '@clinic-core/sync/mutations'
import {
  createEmptyClinicState,
  newVisit,
  type Attachment,
  type ClinicState,
  type Owner,
  type Patient,
  type Visit,
} from '@/shared/domain/types'
import { initialSession, reducer, type Action, type Store } from '../store'

/**
 * Entity-staged sync (ADR-0051): saves diff into row-level mutations, pulls
 * merge by id, and the reducer owns the Visit lock and amendment invariants.
 */

const baseStore = (): Store => ({
  data: { ...createEmptyClinicState(), clinic: { ...createEmptyClinicState().clinic, id: 'c-1', name: 'Clinic', setupComplete: true } },
  session: { ...initialSession },
})

const O1 = '11111111-1111-4111-8111-111111111111'
const O2 = '11111111-1111-4111-8111-222222222222'
const P1 = '22222222-2222-4222-8222-111111111111'
const V1 = '33333333-3333-4333-8333-111111111111'
const T1 = '44444444-4444-4444-8444-111111111111'
const R1 = '55555555-5555-4555-8555-111111111111'
const D1 = '66666666-6666-4666-8666-111111111111'
const ATT1 = '77777777-7777-4777-8777-111111111111'

const owner = (id: string = O1, name = 'Nan'): Owner => ({ id, name, phone: '0810000000', version: 1 })
const patient = (id: string = P1, ownerId: string = O1): Patient => ({
  id,
  ownerId,
  mrn: 'PT-2026-0001',
  name: 'Moo Daeng',
  species: 'Dog',
  breed: 'Mixed',
  sex: 'Male',
  birthDate: '2021-03-12',
  allergies: [],
  medicalAlerts: [],
  version: 1,
})

const working = (): ClinicState => {
  const empty = createEmptyClinicState()
  return {
    ...empty,
    clinic: { ...empty.clinic, id: 'c-1', name: 'Clinic', setupComplete: true },
    owners: [owner()],
    patients: [patient()],
  }
}

const apply = (data: ClinicState, action: Action): ClinicState => reducer({ data, session: initialSession }, action).data

const addVisit = (data: ClinicState, id = V1): ClinicState => apply(data, { type: 'visitStart', visit: newVisit(id, P1, '2026-12-08T09:00:00.000Z') })

const connected = (): Store => reducer(baseStore(), { type: 'syncConfigure', url: 'https://sync.test/', deviceName: ' Front desk ', token: ' tok ', clinicId: 'c-1', deviceId: 'dev-1' })

describe('reducer — entity sync connection', () => {
  it('validates the server url and trims connection fields', () => {
    const rejected = reducer(baseStore(), { type: 'syncConfigure', url: 'sync.example.com', deviceName: '' })
    expect(rejected.session.syncConfig).toBeUndefined()
    expect(rejected.session.lastRejection).toMatchObject({ code: 'sync.invalid_url' })

    const next = connected()
    expect(next.session.syncConfig).toEqual({ url: 'https://sync.test/', token: 'tok', deviceName: 'Front desk', clinicId: 'c-1', deviceId: 'dev-1' })
    expect(next.session.syncDeviceId).toBe('dev-1')
    expect(next.session).toMatchObject({ syncStatus: 'pending', syncDirty: true })
  })

  it('invalidates the cursor when pointing at a different server or clinic', () => {
    const store: Store = {
      data: baseStore().data,
      session: { ...initialSession, syncConfig: { url: 'http://a.test', deviceName: 'Front desk' }, syncStatus: 'synced', serverVersion: 2, syncDirty: false },
    }
    const changed = reducer(store, { type: 'syncConfigure', url: 'http://b.test', deviceName: 'Front desk' })
    expect(changed.session.serverVersion).toBeUndefined()
    expect(changed.session.syncDirty).toBe(true)
    const sameServer = reducer(store, { type: 'syncConfigure', url: 'http://a.test', deviceName: 'Renamed' })
    expect(sameServer.session.serverVersion).toBe(2)
    expect(sameServer.session.syncDirty).toBe(false)
  })

  it('turns sync off without dropping the document and blocks requests while revoked', () => {
    const off = reducer(connected(), { type: 'syncDisable' })
    expect(off.session.syncConfig).toBeUndefined()
    expect(off.session.syncStatus).toBe('disabled')
    const revoked = reducer(connected(), { type: 'syncSettled', outcome: { type: 'revoked' } })
    expect(revoked.session.syncStatus).toBe('revoked')
    expect(reducer(revoked, { type: 'syncRequest' })).toBe(revoked)
    expect(reducer(connected(), { type: 'syncRequest' }).session.syncStatus).toBe('pending')
  })

  it('restores the connection and unsynced flag on hydrate', () => {
    const config = { url: 'https://sync.test', deviceName: 'Front desk' }
    const next = reducer(baseStore(), { type: 'hydrate', data: working(), syncConfig: config, unsynced: true, deviceId: 'dev-1' })
    expect(next.session).toMatchObject({ syncConfig: config, syncDirty: true, syncDeviceId: 'dev-1', syncStatus: 'pending' })
  })
})

describe('reducer — sync outcomes', () => {
  it('records the cursor, rejects and Needs review state', () => {
    const rejected = [{ mutationId: 'm-1', entityType: 'visit_section', entityId: 'v-1', code: 'VISIT_LOCKED', message: 'locked' }]
    const conflicted = reducer(connected(), {
      type: 'syncSettled',
      outcome: { type: 'synced', cursor: 6, rejected },
    })
    expect(conflicted.session).toMatchObject({
      syncStatus: 'conflict',
      serverVersion: 6,
      syncDirty: true,
      syncRejected: rejected,
      syncError: undefined,
    })
    const cleared = reducer(conflicted, { type: 'syncDiscardRejected' })
    expect(cleared.session).toMatchObject({ syncStatus: 'pending', syncRejected: undefined, syncDirty: false })
  })

  it('distinguishes offline, failed and revoked outcomes', () => {
    const offline = reducer(connected(), { type: 'syncSettled', outcome: { type: 'network', online: false } })
    expect(offline.session).toMatchObject({ syncStatus: 'offline' })
    const failed = reducer(connected(), { type: 'syncSettled', outcome: { type: 'network', online: true } })
    expect(failed.session.syncStatus).toBe('failed')
    const invalid = reducer(connected(), { type: 'syncSettled', outcome: { type: 'invalid', message: 'bad' } })
    expect(invalid.session).toMatchObject({ syncStatus: 'failed', syncError: 'bad' })
    const revoked = reducer(connected(), { type: 'syncSettled', outcome: { type: 'revoked' } })
    expect(revoked.session.syncStatus).toBe('revoked')
  })

  it('applies a pull result atomically with its cursor and rejections', () => {
    const merged = working()
    const next = reducer(connected(), { type: 'syncApplied', data: merged, cursor: 9, rejected: [] })
    expect(next.data).toBe(merged)
    expect(next.session).toMatchObject({ syncStatus: 'synced', serverVersion: 9, syncedAt: expect.any(String), syncDirty: false })
    const withRejection = reducer(connected(), {
      type: 'syncApplied',
      data: merged,
      cursor: 9,
      rejected: [{ mutationId: 'm-1', entityType: 'owner', entityId: 'o-1', code: 'NOT_FOUND', message: 'gone' }],
    })
    expect(withRejection.session).toMatchObject({ syncStatus: 'conflict', syncDirty: true })
  })

  it('marks local edits dirty on commit', () => {
    const next = reducer(connected(), { type: 'ownerCreate', owner: owner(O2) })
    expect(next.session.syncDirty).toBe(true)
  })
})

const draftStore = (): Store => ({ data: addVisit(working()), session: { ...initialSession } })

describe('reducer — Visit lifecycle', () => {
  it('finalizes a draft, locks edits and resists discarding', () => {
    const store = draftStore()
    const finalized = reducer(store, { type: 'visitFinalized', visitId: V1, finalizedAt: '2026-12-08T10:00:00Z' })
    const visit = finalized.data.visits[0]
    expect(visit.status).toBe('finalized')
    expect(visit.finalizedAt).toBe('2026-12-08T10:00:00Z')
    expect(finalized.session.syncDirty).toBe(false)

    const patched = reducer(finalized, { type: 'visitPatch', visitId: V1, patch: { cc: 'changed' } })
    expect(patched.data.visits[0].cc).toBe('')
    expect(patched.session.lastRejection).toMatchObject({ code: 'visit.finalized_readonly' })

    const discarded = reducer(finalized, { type: 'visitDiscard', visitId: V1 })
    expect(discarded.data.visits).toHaveLength(1)
    expect(discarded.session.lastRejection).toMatchObject({ code: 'visit.finalized_locked' })
  })

  it('appends amendments only to finalized visits and validates their content', () => {
      const draft = draftStore()
    const tooEarly = reducer(draft, {
      type: 'visitAmend',
      amendment: { id: 'a-1', visitId: V1, authorId: 'u-1', reason: 'typo', content: 'fix', createdAt: '2026-12-08T10:05:00Z' },
    })
    expect(tooEarly.data.visits[0].amendments).toHaveLength(0)
    expect(tooEarly.session.lastRejection).toMatchObject({ code: 'visit.not_finalized' })

    const finalized = reducer(draft, { type: 'visitFinalized', visitId: V1, finalizedAt: '2026-12-08T10:00:00Z' })
    const malformed = reducer(finalized, {
      type: 'visitAmend',
      amendment: { id: 'a-1', visitId: V1, authorId: 'u-1', reason: ' ', content: '', createdAt: '2026-12-08T10:05:00Z' },
    })
    expect(malformed.session.lastRejection).toMatchObject({ code: 'amendment.required' })

    const amended = reducer(finalized, {
      type: 'visitAmend',
      amendment: { id: 'a-1', visitId: V1, authorId: 'u-1', reason: ' typo ', content: ' corrected ', createdAt: '2026-12-08T10:05:00Z' },
    })
    expect(amended.data.visits[0].amendments).toEqual([
      { id: 'a-1', visitId: V1, authorId: 'u-1', reason: 'typo', content: 'corrected', createdAt: '2026-12-08T10:05:00Z' },
    ])
    expect(amended.session.syncDirty).toBe(false)
    // Appending the same amendment twice is a no-op.
    expect(reducer(amended, { type: 'visitAmend', amendment: amended.data.visits[0].amendments[0] })).toBe(amended)
  })

  it('tracks attachment upload state without staging a mutation', () => {
    const attachment: Attachment = {
      id: ATT1,
      patientId: P1,
      visitId: V1,
      kind: 'photo',
      caption: 'x',
      mime: 'image/jpeg',
      bytes: 10,
      storage: 'local-idb',
      uploadStatus: 'pending',
      createdAt: '2026-12-08T09:00:00Z',
    }
    const store: Store = {
      data: { ...addVisit(working()), attachments: [attachment] },
      session: { ...initialSession, syncDirty: false },
    }
    const uploaded = reducer(store, { type: 'attachmentUploadState', id: ATT1, uploadStatus: 'uploaded', bytes: 12 })
    expect(uploaded.data.attachments[0]).toMatchObject({ uploadStatus: 'uploaded', bytes: 12 })
    expect(uploaded.session.syncDirty).toBe(false)
    expect(reducer(uploaded, { type: 'attachmentUploadState', id: ATT1, uploadStatus: 'uploaded', bytes: 12 })).toBe(uploaded)
    expect(reducer(uploaded, { type: 'attachmentUploadState', id: 'missing', uploadStatus: 'failed' })).toBe(uploaded)
  })
})

describe('clinicMutations', () => {
  const options = { now: 100, newId: () => 'm-1' }

  it('stages created owners, patients and visits, skipping non-uuid legacy ids', () => {
    const before = createEmptyClinicState()
    const after = { ...before, owners: [owner()], patients: [patient()] }
    const created = clinicMutations(before, after, options)
    expect(created.map((m) => [m.entity_type, m.entity_id])).toEqual([
      ['owner', O1],
      ['patient', P1],
    ])
    expect(created[1].payload).toMatchObject({ owner_id: O1, name: 'Moo Daeng', species: 'Dog', breed: 'Mixed', sex: 'Male', birth_date: '2021-03-12' })
    expect(clinicMutations(before, { ...before, owners: [owner('legacy-id')] }, options)).toEqual([])
  })

  it('stages nothing for unchanged entities', () => {
    const state = working()
    expect(clinicMutations(state, { ...state, owners: [...state.owners] }, options)).toEqual([])
  })

  it('diffs visit sections, clears follow-up dates and upserts/deletes children', () => {
    const base = addVisit(working())
    const original = base.visits[0]
    const edited: Visit = {
      ...original,
      cc: 'Vomiting',
      hx: 'Two days',
      pe: { ...original.pe, weightKg: '12.5', notes: 'quiet' },
      assessment: { notes: 'gastro', diagnoses: [{ id: D1, description: 'gastritis', status: 'confirmed' }] },
      tx: { items: [{ id: T1, description: 'IV fluids' }] },
      rx: { items: [{ id: R1, medication: 'Cerenia', dose: '1 ml', route: 'SC', frequency: 'SID', duration: '3d', quantity: '3', instructions: '' }] },
      plan: { text: 'rest', followUpDate: '2026-12-12' },
    }
    const mutations = clinicMutations(base, { ...base, visits: [edited] }, options)
    const sections = mutations.filter((m) => m.entity_type === 'visit_section').map((m) => m.payload.section)
    expect(sections).toEqual(['cc', 'hx', 'pe', 'assessment', 'plan'])
    expect(mutations.filter((m) => m.entity_type === 'visit_treatment')).toHaveLength(1)
    expect(mutations.filter((m) => m.entity_type === 'visit_prescription')).toHaveLength(1)

    const withFollowUp = { ...base, visits: [edited] }
    const removedFollowUp = clinicMutations(withFollowUp, { ...base, visits: [{ ...edited, plan: { text: 'rest' } }] }, options)
    expect(removedFollowUp.find((m) => m.entity_type === 'visit_section')?.payload).toEqual({ section: 'plan', clear_follow_up_date: true })

    const cleared = clinicMutations(withFollowUp, { ...base, visits: [{ ...edited, tx: { items: [] }, rx: { items: [] } }] }, options)
    expect(cleared.find((m) => m.entity_type === 'visit_treatment')?.payload.deleted).toBe(true)
    expect(cleared.find((m) => m.entity_type === 'visit_prescription')?.payload.deleted).toBe(true)
  })

  it('never stages mutations for a finalized visit', () => {
    const base = addVisit(working())
    const finalized: Visit = { ...base.visits[0], status: 'finalized', cc: 'locked' }
    expect(clinicMutations(base, { ...base, visits: [finalized] }, options)).toEqual([])
  })

  it('snapshots every syncable entity for initial connect', () => {
    const data = addVisit(working())
    const mutations = snapshotMutations(data, { now: 10, newId: () => 'm' })
    expect(mutations.map((m) => m.entity_type)).toEqual(['owner', 'patient', 'visit'])
    expect(isUuid('00000000-0000-4000-8000-000000000000')).toBe(true)
    expect(isUuid('legacy')).toBe(false)
  })
})

const response = (overrides: Partial<Parameters<typeof applyPullResponse>[1]> = {}) => ({
  server_time: '2026-12-08T10:00:00Z',
  cursor: 4,
  owners: [],
  patients: [],
  visits: [],
  treatments: [],
  prescriptions: [],
  attachments: [],
  amendments: [],
  ...overrides,
})

describe('applyPullResponse', () => {
  it('merges owners, patients and visits without touching local-only collections', () => {
    const local: ClinicState = {
      ...working(),
      appointments: [{ id: 'ap-1', patientId: 'p-1', startsAt: '2026-12-08T10:00:00Z', durationMin: 30, reason: 'check', vetName: '', status: 'booked', version: 1 }],
      audit: [{ id: 'au-1', action: 'x', entityType: 'y', entityId: 'z', summary: '', occurredAt: '2026-12-08T09:00:00Z' }],
    }
    const merged = applyPullResponse(
      local,
      response({
        owners: [{ id: 'o-1', name: 'Nok', phone: '0899', email: 'n@example.com', address: 'Bangkok', updated_at: '2026-12-08T10:00:00Z' }],
        patients: [
          {
            id: 'p-2',
            owner_id: 'o-1',
            mrn: 'PT-2026-0002',
            name: 'Mali',
            species: 'Cat',
            breed: 'Siamese',
            sex: 'Female',
            birth_date: '2023-01-02',
            weight_kg: '3.4',
            microchip: '123',
            allergies: ['penicillin'],
            medical_alerts: ['seizures'],
            diagnoses: [{ id: 'd-1', description: 'asthma', status: 'confirmed' }],
            updated_at: '2026-12-08T10:00:00Z',
          },
        ],
        visits: [
          {
            id: 'v-1',
            patient_id: 'p-1',
            veterinarian_id: 'u-1',
            status: 'finalized',
            cc: 'Vomiting',
            hx: '',
            pe_vitals: { weightKg: '12.5', tempC: '38.5' },
            pe_notes: 'quiet',
            assessment: 'gastro',
            diagnoses: [{ id: 'd-1', description: 'gastritis', status: 'confirmed' }],
            plan: 'rest',
            follow_up_date: '2026-12-12',
            opened_at: '2026-12-08T09:00:00.000Z',
            finalized_at: '2026-12-08T09:30:00Z',
            finalized_by: 'u-1',
            version: 2,
            updated_at: '2026-12-08T10:00:00Z',
          },
        ],
        treatments: [{ id: 't-1', visit_id: 'v-1', name: 'IV fluids', notes: '', performed_at: '2026-12-08T09:10:00Z', deleted_at: null, updated_at: '2026-12-08T10:00:00Z' }],
        prescriptions: [
          {
            id: 'r-1',
            visit_id: 'v-1',
            medication: 'Cerenia',
            dose: '1 ml',
            route: 'SC',
            frequency: 'SID',
            duration: '3d',
            quantity: '3',
            instructions: '',
            deleted_at: null,
            updated_at: '2026-12-08T10:00:00Z',
          },
        ],
        amendments: [{ id: 'a-1', visit_id: 'v-1', author_id: 'u-1', reason: 'typo', content: 'fixed', created_at: '2026-12-08T09:45:00Z' }],
        attachments: [
          {
            id: 'att-1',
            visit_id: null,
            patient_id: 'p-1',
            media_type: 'document',
            mime_type: 'application/pdf',
            storage_key: 'clinics/c/patients/p-1/att-1.pdf',
            caption: 'bloods',
            category: 'document',
            upload_status: 'uploaded',
            byte_size: 120,
            content_hash: 'abc',
            created_at: '2026-12-08T09:50:00Z',
            updated_at: '2026-12-08T09:50:00Z',
          },
        ],
      }),
    )

    expect(merged.owners.find((o) => o.id === 'o-1')).toMatchObject({ name: 'Nok', address: 'Bangkok' })
    expect(merged.patients.find((p) => p.id === 'p-2')).toMatchObject({ species: 'Cat', allergies: ['penicillin'], diagnoses: [{ id: 'd-1', description: 'asthma', status: 'confirmed' }] })
    const visit = merged.visits.find((v) => v.id === 'v-1')!
    expect(visit).toMatchObject({ status: 'finalized', cc: 'Vomiting', pe: { weightKg: '12.5', tempC: '38.5', notes: 'quiet' }, plan: { text: 'rest', followUpDate: '2026-12-12' } })
    expect(visit.tx.items).toEqual([{ id: 't-1', description: 'IV fluids' }])
    expect(visit.rx.items[0]).toMatchObject({ id: 'r-1', medication: 'Cerenia' })
    expect(visit.amendments).toEqual([{ id: 'a-1', visitId: 'v-1', authorId: 'u-1', reason: 'typo', content: 'fixed', createdAt: '2026-12-08T09:45:00Z' }])
    expect(merged.attachments[0]).toMatchObject({ id: 'att-1', storage: 'cloud', uploadStatus: 'uploaded', mime: 'application/pdf', bytes: 120 })
    expect(merged.appointments).toHaveLength(1)
    expect(merged.audit).toHaveLength(1)

    // Re-applying the same response is idempotent (no duplicate amendments/children).
    const again = applyPullResponse(merged, response())
    expect(again.owners).toEqual(merged.owners)
    expect(again.visits.find((v) => v.id === 'v-1')?.amendments).toHaveLength(1)
  })

  it('removes deleted treatment and prescription rows and keeps local bytes for uploaded attachments', () => {
    const local: ClinicState = {
      ...addVisit(working()),
      attachments: [
        {
          id: 'att-1',
          patientId: 'p-1',
          kind: 'photo',
          caption: 'x',
          mime: 'image/jpeg',
          bytes: 10,
          storage: 'local-idb',
          uploadStatus: 'uploaded',
          createdAt: '2026-12-08T09:00:00Z',
        },
      ],
    }
    const withChildren: ClinicState = {
      ...local,
      visits: [{ ...local.visits[0], tx: { items: [{ id: 't-1', description: 'x' }] }, rx: { items: [{ id: 'r-1', medication: 'y', dose: '', route: '', frequency: '', duration: '' }] } }],
    }
    const merged = applyPullResponse(withChildren, {
      ...response(),
      visits: [
        {
          id: 'v-1',
          patient_id: 'p-1',
          veterinarian_id: 'u-1',
          status: 'draft',
          cc: '',
          hx: '',
          pe_vitals: {},
          pe_notes: '',
          assessment: '',
          diagnoses: [],
          plan: '',
          follow_up_date: null,
          opened_at: '2026-12-08T09:00:00.000Z',
          finalized_at: null,
          finalized_by: null,
          version: 1,
          updated_at: '2026-12-08T10:00:00Z',
        },
      ],
      treatments: [{ id: 't-1', visit_id: 'v-1', name: 'x', notes: '', performed_at: '2026-12-08T09:10:00Z', deleted_at: '2026-12-08T10:00:00Z', updated_at: '2026-12-08T10:00:00Z' }],
      prescriptions: [
        {
          id: 'r-1',
          visit_id: 'v-1',
          medication: 'y',
          dose: '',
          route: '',
          frequency: '',
          duration: '',
          quantity: '',
          instructions: '',
          deleted_at: '2026-12-08T10:00:00Z',
          updated_at: '2026-12-08T10:00:00Z',
        },
      ],
      attachments: [
        {
          id: 'att-1',
          visit_id: null,
          patient_id: 'p-1',
          media_type: 'photo',
          mime_type: 'image/jpeg',
          storage_key: 'k',
          caption: 'x',
          category: 'photo',
          upload_status: 'uploaded',
          byte_size: 12,
          content_hash: null,
          created_at: '2026-12-08T09:00:00Z',
          updated_at: '2026-12-08T10:00:00Z',
        },
      ],
    })
    const visit = merged.visits.find((v) => v.id === 'v-1')!
    expect(visit.tx.items).toEqual([])
    expect(visit.rx.items).toEqual([])
    expect(merged.attachments[0]).toMatchObject({ storage: 'local-idb', uploadStatus: 'uploaded', bytes: 12 })
  })
})
