import { describe, expect, it } from 'vitest'
import { createEmptyClinicState, type ClinicState } from '@/shared/domain/types'
import type { ImportRow } from '@/shared/domain/import'
import { initialSession, reducer, type Store } from '../store'

/**
 * The import path (docs/BACKEND.md B2): one audited transition per file,
 * owner matching by phone, patient dedupe, MRN sequencing, and a by-id merge
 * that never overwrites local records or the clinic identity.
 */

const baseStore = (data?: Partial<ClinicState>): Store => ({
  data: { ...createEmptyClinicState(), ...data },
  session: { ...initialSession },
})

const patient = (id: string, name: string, mrn: string) => ({
  id,
  ownerId: 'o-1',
  mrn,
  name,
  species: 'Dog' as const,
  breed: '',
  sex: 'Male' as const,
  birthDate: '',
  allergies: [],
  medicalAlerts: [],
  version: 1,
})

const row = (overrides: Partial<ImportRow> = {}): ImportRow => ({
  line: 2,
  ownerName: 'Kanya',
  ownerPhone: '0810000000',
  patientName: 'Moo Daeng',
  species: 'Dog',
  sex: 'male',
  birthDate: '2021-03-12',
  visitAt: '05/01/2026',
  visitNote: 'Check-up',
  ...overrides,
})

describe('importRows', () => {
  it('creates the owner, patient and visit and audits once', () => {
    const next = reducer(baseStore(), { type: 'importRows', rows: [row()], source: 'records.csv', sourceHash: 'abcdef1234567890' })
    expect(next.data.owners).toHaveLength(1)
    expect(next.data.patients).toHaveLength(1)
    expect(next.data.patients[0].mrn).toMatch(new RegExp(`^PT-${new Date().getFullYear()}-0001$`))
    expect(next.data.patients[0].birthDate).toBe('2021-03-12')
    expect(next.data.visits).toHaveLength(1)
    expect(next.data.visits[0].openedAt).toBe('2026-01-05T00:00:00.000Z')
    expect(next.data.visits[0].cc).toBe('Check-up')
    expect(next.data.audit).toHaveLength(1)
    expect(next.data.audit[0].action).toBe('clinic.import')
    expect(next.data.audit[0].summary).toContain('(abcdef12)')
    expect(next.session.lastImport?.patientsAdded).toBe(1)
  })

  it('never duplicates an owner or patient, but keeps each row as a visit', () => {
    const first = reducer(baseStore(), { type: 'importRows', rows: [row()] })
    const second = reducer(first, { type: 'importRows', rows: [row({ visitAt: '06/01/2026', visitNote: 'Recheck' })] })
    expect(second.data.owners).toHaveLength(1)
    expect(second.data.patients).toHaveLength(1)
    expect(second.data.visits).toHaveLength(2)
    expect(second.session.lastImport?.patientsSkipped).toBe(1)
  })

  it('adds nothing when the identical file is imported again (BUG-06)', () => {
    const first = reducer(baseStore(), { type: 'importRows', rows: [row()] })
    const second = reducer(first, { type: 'importRows', rows: [row()] })
    expect(second.data.visits).toHaveLength(1)
    expect(second.session.lastImport?.visitsAdded).toBe(0)
    expect(second.session.lastImport?.visitsSkipped).toBe(1)
    expect(second.session.lastImport?.patientsAdded).toBe(0)
  })

  it('continues the MRN sequence after existing patients', () => {
    const year = new Date().getFullYear()
    const store = baseStore({ patients: [patient('p-1', 'Old', `PT-${year}-0004`)] })
    const next = reducer(store, { type: 'importRows', rows: [row()] })
    expect(next.data.patients.map((entry) => entry.mrn)).toEqual([`PT-${year}-0004`, `PT-${year}-0005`])
  })

  it('imports the patient but reports a visit whose date cannot be read', () => {
    const next = reducer(baseStore(), { type: 'importRows', rows: [row({ visitAt: 'whenever' })] })
    expect(next.data.patients).toHaveLength(1)
    expect(next.data.visits).toHaveLength(0)
    expect(next.session.lastImport?.skipped).toEqual([{ line: 2, reason: 'visit.date_invalid' }])
  })
})

const incoming = (): ClinicState => {
  const state = createEmptyClinicState()
  state.clinic = { ...state.clinic, name: 'Other Clinic' }
  state.patients = [patient('p-remote', 'Remote', `PT-${new Date().getFullYear()}-0001`)]
  state.visits = [
    {
      id: 'v-remote',
      patientId: 'p-remote',
      openedAt: '2026-01-01T00:00:00.000Z',
      cc: '',
      hx: '',
      pe: { weightKg: '', tempC: '', heartRate: '', respRate: '', notes: '' },
      assessment: { notes: '', diagnoses: [] },
      tx: { items: [] },
      rx: { items: [] },
      plan: { text: '' },
      version: 1,
    },
  ]
  return state
}

describe('importDocument', () => {
  it('adds new records and keeps records that already exist', () => {
    const year = new Date().getFullYear()
    const local = baseStore({ patients: [patient('p-remote', 'Local version', `PT-${year}-0001`)] })
    const next = reducer(local, { type: 'importDocument', document: incoming(), source: 'export.json' })
    expect(next.data.patients).toHaveLength(1)
    expect(next.data.patients[0].name).toBe('Local version')
    expect(next.data.visits).toHaveLength(1)
    expect(next.session.lastImport?.recordsKept).toBe(1)
  })

  it('never overwrites the clinic identity', () => {
    const local = baseStore()
    const next = reducer(local, { type: 'importDocument', document: incoming() })
    expect(next.data.clinic.name).toBe(local.data.clinic.name)
  })

  it('keeps MRNs unique when two records claim the same one', () => {
    const year = new Date().getFullYear()
    const local = baseStore({ patients: [patient('p-local', 'Local', `PT-${year}-0001`)] })
    const next = reducer(local, { type: 'importDocument', document: incoming() })
    const mrns = next.data.patients.map((entry) => entry.mrn)
    expect(mrns).toHaveLength(2)
    expect(new Set(mrns).size).toBe(2)
  })

  it('refuses a file that is not a clinic document', () => {
    const next = reducer(baseStore(), { type: 'importDocument', document: { clinic: {}, patients: 'nope' } })
    expect(next.session.lastRejection?.code).toBe('import.invalid_document')
    expect(next.data.patients).toHaveLength(0)
  })
})
