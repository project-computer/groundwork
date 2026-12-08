import { describe, expect, it } from 'vitest'
import { listDevices, pullDocument, pushDocument, revokeDevice, type SyncConfig, type SyncMeta } from '@/shared/api/sync'
import { batchRemaining } from '@/shared/domain/pharmacy'
import { createEmptyClinicState, type ClinicState } from '@/shared/domain/types'
import { initialSession, reducer, type Action } from '../store'
import { runSync, type SyncResult } from '../sync'

const url = process.env.SYNC_LIVE_URL
const token = process.env.SYNC_LIVE_TOKEN

/**
 * End to end: the real sync cycle, transport and reducer against a real sync
 * server (`make test-sync-e2e` builds and starts one). Nothing is mocked —
 * this is the proof that the client and `apps/sync-server` agree on the wire
 * and that two computers end up sharing one clinic document.
 *
 * Skipped unless `SYNC_LIVE_URL` is set, so the ordinary unit run never
 * depends on a server. Each test uses its own clinic and device ids, so the
 * suite is independent of whatever the server already holds.
 */

/** The document a cycle ended with, when it ended by adopting one. */
const adopted = (result: SyncResult): ClinicState => (result.outcome.type === 'pulled' ? result.outcome.document : createEmptyClinicState())

/** Applies one reducer action to a document, exactly as the app would. */
const apply = (data: ClinicState, action: Action): ClinicState => reducer({ data, session: initialSession }, action).data

const addOwner = (data: ClinicState, name: string): ClinicState =>
  apply(data, { type: 'ownerCreate', owner: { id: `owner-${name.toLowerCase().replace(/\W+/g, '-')}`, name, phone: '0810000000', version: 0 } })

/** A clinic that has already registered a patient and received medicine. */
const workingClinic = (): ClinicState => {
  let data: ClinicState = { ...createEmptyClinicState(), clinic: { ...createEmptyClinicState().clinic, name: 'Live Test Clinic', setupComplete: true } }
  data = apply(data, { type: 'ownerCreate', owner: { id: 'o-1', name: 'Nan', phone: '0810000000', version: 0 } })
  data = apply(data, { type: 'patientCreate', ownerId: 'o-1', patient: { id: 'p-1', name: 'Moo Daeng', species: 'Dog', breed: '', sex: 'Male', birthDate: '2021-03-12' } })
  data = apply(data, { type: 'supplierCreate', supplier: { id: 's-1', name: 'Vet Supply Co', version: 0 } })
  data = apply(data, {
    type: 'productCreate',
    product: {
      name: 'Amoxicillin 50 mg',
      sku: 'AMOX-50',
      category: 'medicine',
      type: 'medicine',
      regulatory: 'veterinary_medicine',
      unit: 'box',
      purchasePriceMinor: 12000,
      sellingPriceMinor: 18000,
      trackBatches: true,
      trackExpiry: true,
      minimumStock: 5,
    },
  })
  return apply(data, {
    type: 'purchaseReceive',
    supplierId: 's-1',
    invoiceNumber: 'INV-001',
    lines: [{ productId: data.products[0].id, batchNumber: 'A001', expiryDate: '2099-12', quantity: 100, unitCostMinor: 10000 }],
  })
}

const config = (deviceName: string): SyncConfig => ({ url: url!, token, deviceName })
const freshMeta = (deviceId: string): SyncMeta => ({ deviceId, serverVersion: 0, dirty: false })
const ownerNames = (data: unknown) => (data as ClinicState).owners.map((owner) => owner.name).toSorted()

/** Two computers holding the same version of one clinic. */
const twoComputers = async () => {
  const base = workingClinic()
  // The server hosts several clinics across this suite, so each computer names
  // the clinic it belongs to instead of relying on discovery.
  const frontDesk = { config: { ...config('Front desk'), clinicId: base.clinic.id }, meta: freshMeta('dev-front') }
  const backOffice = { config: { ...config('Back office'), clinicId: base.clinic.id }, meta: freshMeta('dev-back') }

  const uploaded = await runSync({ ...frontDesk, document: base, dirty: true, online: true })
  expect(uploaded.outcome).toMatchObject({ type: 'pushed', version: 1 })
  const joined = await runSync({ ...backOffice, document: createEmptyClinicState(), dirty: true, online: true })
  expect(joined.outcome).toMatchObject({ type: 'pulled', version: 1 })

  return { frontDesk, backOffice, base, uploaded, joined, backOfficeDocument: adopted(joined) }
}

/** The back office pushes its own edit after the front desk already moved the document on. */
const backOfficeConflicts = async () => {
  const pair = await twoComputers()
  const frontDeskEdits = addOwner(pair.base, 'Added at the front desk')
  const frontDeskPushed = await runSync({ ...pair.frontDesk, meta: pair.uploaded.meta, document: frontDeskEdits, dirty: true, online: true })
  expect(frontDeskPushed.outcome).toMatchObject({ type: 'pushed', version: 2 })

  const backOfficeEdits = addOwner(pair.backOfficeDocument, 'Added in the back office')
  const refused = await runSync({ ...pair.backOffice, meta: pair.joined.meta, document: backOfficeEdits, dirty: true, online: true })
  expect(refused.outcome).toMatchObject({ type: 'conflict', version: 2 })

  return { ...pair, frontDeskEdits, frontDeskPushed, backOfficeEdits, refused }
}

describe.skipIf(!url)('live sync server', () => {
  it('uploads a clinic with its patients and its pharmacy stock', async () => {
    const frontDesk = workingClinic()

    const result = await runSync({ config: { ...config('Front desk'), clinicId: frontDesk.clinic.id }, meta: freshMeta('dev-upload'), document: frontDesk, dirty: true, online: true })

    expect(result.outcome).toMatchObject({ type: 'pushed', version: 1 })
    const pulled = await pullDocument(config('Front desk'), frontDesk.clinic.id, 0)
    const stored = pulled.document as ClinicState
    expect(stored.patients.map((patient) => patient.name)).toEqual(['Moo Daeng'])
    expect(batchRemaining(stored.stockMovements, frontDesk.batches[0].id)).toBe(100)
  })

  it('lets a second computer join the clinic and see exactly what the first one holds', async () => {
    const { base, joined, backOfficeDocument } = await twoComputers()

    expect(backOfficeDocument.clinic.id).toBe(base.clinic.id)
    expect(ownerNames(backOfficeDocument)).toEqual(['Nan'])
    expect(backOfficeDocument.batches.map((batch) => batch.batchNumber)).toEqual(['A001'])
    expect(backOfficeDocument.stockMovements.map((movement) => movement.quantityDelta)).toEqual([100])
    expect(joined.meta).toMatchObject({ serverVersion: 1, dirty: false })
    // A device appears in the device list when it first writes (pushes). The
    // back office has only read so far; the conflict test below lists both.
  })

  it('refuses to merge two computers that changed the same data', async () => {
    const { base, refused } = await backOfficeConflicts()

    // The back office still sits on version 1 with its edit pending, and is
    // handed the other copy to look at.
    expect(refused.meta).toMatchObject({ serverVersion: 1, dirty: true })
    const otherCopy = refused.outcome.type === 'conflict' ? refused.outcome.document : null
    expect(otherCopy && ownerNames(otherCopy)).toEqual(['Added at the front desk', 'Nan'])

    // Both computers are now known to the server: the front desk wrote, and
    // the back office's refused attempt still registered it.
    const devices = await listDevices(config('Front desk'), base.clinic.id)
    expect(devices?.map((device) => device.name).toSorted()).toEqual(['Back office', 'Front desk'])

    // Until someone decides, the server still holds the front desk's version.
    const untouched = await pullDocument(config('Front desk'), base.clinic.id, 0)
    expect(ownerNames(untouched.document)).toEqual(['Added at the front desk', 'Nan'])
  })

  it('"Use the other device\'s version" drops this device\'s unsynced edits', async () => {
    const { base, backOffice, backOfficeEdits, refused } = await backOfficeConflicts()

    const chosen = await runSync({ ...backOffice, meta: refused.meta, document: backOfficeEdits, dirty: true, online: true, resolution: { choice: 'server', version: 2 } })

    expect(chosen.outcome).toMatchObject({ type: 'pulled', version: 2 })
    expect(ownerNames(adopted(chosen))).toEqual(['Added at the front desk', 'Nan'])
    expect(chosen.meta).toMatchObject({ serverVersion: 2, dirty: false })

    // The front desk's work is intact and the back office's edit never reached the server.
    const stored = await pullDocument(config('Front desk'), base.clinic.id, 0)
    expect(ownerNames(stored.document)).toEqual(['Added at the front desk', 'Nan'])
  })

  it('"Keep this device\'s version" replaces the server copy, and the other computer sees it', async () => {
    const { frontDesk, backOffice, frontDeskEdits, frontDeskPushed, backOfficeEdits, refused } = await backOfficeConflicts()

    const kept = await runSync({ ...backOffice, meta: refused.meta, document: backOfficeEdits, dirty: true, online: true, resolution: { choice: 'local', version: 2 } })
    expect(kept.outcome).toMatchObject({ type: 'pushed', version: 3 })
    expect(kept.meta).toMatchObject({ serverVersion: 3, dirty: false })

    // The front desk is one version behind with nothing pending: a plain sync catches it up.
    const caughtUp = await runSync({ ...frontDesk, meta: frontDeskPushed.meta, document: frontDeskEdits, dirty: false, online: true })
    expect(caughtUp.outcome).toMatchObject({ type: 'pulled', version: 3 })
    expect(ownerNames(adopted(caughtUp))).toEqual(['Added in the back office', 'Nan'])
  })

  it('treats a retried push as the same request', async () => {
    const document = workingClinic()
    const meta = freshMeta('dev-retry')

    const first = await pushDocument(config('Front desk'), meta, 'request-fixed', document)
    const retry = await pushDocument(config('Front desk'), meta, 'request-fixed', document)

    expect(first).toEqual({ ok: true, version: 1, duplicate: false })
    expect(retry).toEqual({ ok: true, version: 1, duplicate: true })
  })

  it('stops a revoked device without deleting the clinic', async () => {
    const document = workingClinic()
    const clinicConfig = { ...config('Till'), clinicId: document.clinic.id }
    const till = { config: clinicConfig, meta: freshMeta('dev-till') }
    const uploaded = await runSync({ ...till, document, dirty: true, online: true })
    expect(uploaded.outcome).toMatchObject({ type: 'pushed', version: 1 })

    expect(await revokeDevice(config('Front desk'), document.clinic.id, 'dev-till')).toBe(true)

    const refused = await runSync({ ...till, meta: uploaded.meta, document: addOwner(document, 'After revocation'), dirty: true, online: true })
    expect(refused.outcome).toEqual({ type: 'revoked' })
    expect(refused.meta.dirty).toBe(true)

    const devices = await listDevices(config('Front desk'), document.clinic.id)
    expect(devices?.find((device) => device.deviceId === 'dev-till')?.revoked).toBe(true)
    const stillThere = await pullDocument(config('Front desk'), document.clinic.id, 0)
    expect(ownerNames(stillThere.document)).toEqual(['Nan'])
  })
})
