import { afterEach, describe, expect, it } from 'vitest'
import { applyPullResponse } from '@clinic-core/sync/apply-pull'
import { snapshotMutations } from '@clinic-core/sync/mutations'
import type { SyncConfig } from '@clinic-core/sync/types'
import { createEmptyClinicState, type ClinicState } from '@/shared/domain/types'
import { clearOutbox, createClinicApi, drainClinicOutbox, enqueueClinicMutations, enrolDevice, loadOutbox } from '@/shared/api/sync'

const url = process.env.SYNC_LIVE_URL
const enrolmentToken = process.env.SYNC_LIVE_ENROLMENT_TOKEN

/**
 * End to end against a running API (staging or local Compose): two devices
 * enrol with the clinic enrolment token, one pushes a row-level snapshot, and
 * the other pulls it back through the change-log cursor. Skipped unless both
 * `SYNC_LIVE_URL` and `SYNC_LIVE_ENROLMENT_TOKEN` are set.
 */

const enrol = async (name: string): Promise<SyncConfig> => {
  const result = await enrolDevice(url!, name, enrolmentToken!)
  if (!result.ok) throw new Error(result.message)
  return { url: url!, token: result.token, deviceName: name, clinicId: result.clinicId, deviceId: result.deviceId }
}

const workingClinic = (clinicId: string): ClinicState => {
  const base = createEmptyClinicState()
  return {
    ...base,
    clinic: { ...base.clinic, id: clinicId, name: 'Live Test Clinic', setupComplete: true },
    owners: [{ id: '11111111-1111-4111-8111-111111111111', name: 'Nan', phone: '0810000000', version: 1 }],
    patients: [
      {
        id: '22222222-2222-4222-8222-222222222222',
        ownerId: '11111111-1111-4111-8111-111111111111',
        mrn: 'PT-2026-0001',
        name: 'Moo Daeng',
        species: 'Dog',
        breed: 'Mixed',
        sex: 'Male',
        birthDate: '2021-03-12',
        allergies: [],
        medicalAlerts: [],
        version: 1,
      },
    ],
  }
}

afterEach(() => {
  clearOutbox()
  window.localStorage.clear()
})

describe.skipIf(!url || !enrolmentToken)('live clinic API', () => {
  it('pushes a snapshot from one device and pulls it on another', async () => {
    const frontDesk = await enrol('Front desk')
    const backOffice = await enrol('Back office')
    const clinic = workingClinic(frontDesk.clinicId!)
    enqueueClinicMutations(snapshotMutations(clinic, { now: Date.now() }))
    expect(loadOutbox().length).toBeGreaterThan(0)

    const pushed = await drainClinicOutbox(createClinicApi(frontDesk))
    expect(pushed).toMatchObject({ kind: 'done', rejected: 0 })

    const pulled = await createClinicApi(backOffice).pull(0)
    const merged = applyPullResponse(createEmptyClinicState(), pulled)
    expect(merged.owners.map((owner) => owner.name)).toEqual(['Nan'])
    expect(merged.patients.map((patient) => patient.name)).toEqual(['Moo Daeng'])
  })
})
