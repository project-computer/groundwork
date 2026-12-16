import { beforeEach, describe, expect, it, vi } from 'vitest'

// Only the transport is replaced: the network is the boundary. Everything
// above it — the cycle's decisions and the reducer's rules — is the real code.
vi.mock('@/shared/api/sync', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/shared/api/sync')>()
  return { ...actual, pushDocument: vi.fn(), pullDocument: vi.fn() }
})

import { pullDocument, pushDocument, type PullFailure, type PullResult, type PushResult, type SyncConfig, type SyncMeta } from '@/shared/api/sync'
import { createEmptyClinicState, newVisit, type ClinicState, type Owner } from '@/shared/domain/types'
import { initialSession, clinicSyncAdapter, reducer, type Store } from '../store'
import { documentFingerprint, runSync, type SyncInput } from '../sync'

/**
 * Sync: the whole clinic document is the unit of sync. A device
 * pushes only against the exact version it last saw; anything else becomes an
 * explicit conflict. These tests pin the cycle's decisions and the reducer's
 * handling of its outcomes, with the server itself mocked at the transport.
 */

const config: SyncConfig = { url: 'https://sync.test', deviceName: 'Front desk' }

const metaAt = (serverVersion: number, dirty = false): SyncMeta => ({ deviceId: 'dev-1', serverVersion, dirty })

/** One local document for the whole file: a fresh one per call would carry a
 * new clinic id — and a new fingerprint — and prove nothing about retries. */
const local: ClinicState = createEmptyClinicState()

const document = (): ClinicState => local

const owner: Owner = { id: 'o-9', name: 'Nan', phone: '0810000000', version: 1 }

/** A server copy that differs from the local one by one extra owner. */
const serverCopy = (): ClinicState => ({ ...createEmptyClinicState(), clinic: local.clinic, owners: [owner] })

const mockedPush = vi.mocked(pushDocument)
const mockedPull = vi.mocked(pullDocument)

const pushOk = (version: number) => mockedPush.mockResolvedValueOnce({ ok: true, version, duplicate: false })

const pullCurrent = (version: number, clinicId: string | null = local.clinic.id) =>
  mockedPull.mockResolvedValueOnce({ version, document: null, updatedAt: null, clinicId })

const pullCopy = (copy: ClinicState, version: number, clinicId: string | null = local.clinic.id) =>
  mockedPull.mockResolvedValueOnce({ version, document: JSON.parse(JSON.stringify(copy)) as unknown, updatedAt: null, clinicId })

const run = (overrides: Partial<SyncInput<ClinicState>> = {}) =>
  runSync({ config, meta: metaAt(3), document: document(), dirty: false, online: true, adapter: clinicSyncAdapter, ...overrides })

const pushedCall = (index: number) => mockedPush.mock.calls[index]

beforeEach(() => {
  mockedPush.mockReset()
  mockedPull.mockReset()
})

describe('documentFingerprint', () => {
  it('is the same for the same content, across a save and reload', () => {
    const reloaded = JSON.parse(JSON.stringify(local)) as ClinicState
    expect(documentFingerprint(reloaded)).toBe(documentFingerprint(local))
  })

  it('changes as soon as the document changes', () => {
    const before = documentFingerprint(document())
    const withOwner = serverCopy()
    expect(documentFingerprint(withOwner)).not.toBe(before)

    const renamed: ClinicState = { ...withOwner, clinic: { ...withOwner.clinic, name: 'Renamed' } }
    expect(documentFingerprint(renamed)).not.toBe(documentFingerprint(withOwner))
  })
})

describe('runSync — a device with unacknowledged changes', () => {
  it('pushes against the version it last saw, then confirms nothing newer landed', async () => {
    pushOk(4)
    pullCurrent(4)
    const result = await run({ dirty: true })

    expect(result.outcome).toEqual({ type: 'pushed', version: 4 })
    expect(result.meta).toEqual(metaAt(4))
    expect(mockedPush).toHaveBeenCalledTimes(1)
    expect(pushedCall(0)[1].serverVersion).toBe(3)
    expect(mockedPull).toHaveBeenCalledWith(config, document().clinic.id, 4)
  })

  it('applies a copy another device pushed in the same moment', async () => {
    pushOk(4)
    pullCopy(serverCopy(), 5)
    const result = await run({ dirty: true })

    expect(result.outcome).toMatchObject({ type: 'pulled', version: 5 })
    expect(result.meta).toEqual(metaAt(5))
  })

  it('retries the same content under the same request id', async () => {
    mockedPush.mockResolvedValueOnce({ ok: false, reason: 'network' } satisfies PushResult)
    await run({ dirty: true })
    pushOk(4)
    pullCurrent(4)
    await run({ dirty: true })

    expect(pushedCall(1)[2]).toBe(pushedCall(0)[2])
  })

  it('uses a new request id once the content changed', async () => {
    mockedPush.mockResolvedValueOnce({ ok: false, reason: 'network' } satisfies PushResult)
    await run({ dirty: true })
    pushOk(4)
    pullCurrent(4)
    await run({ dirty: true, document: serverCopy() })

    expect(pushedCall(1)[2]).not.toBe(pushedCall(0)[2])
  })
})

describe('restore — the restored document is pushed at the next sync (DW3)', () => {
  it('a synced device that restores shows unsynced, and the next cycle pushes the restored copy', async () => {
    const synced: Store = { data: document(), session: { ...initialSession, syncStatus: 'synced', syncDirty: false } }
    const restored = reducer(synced, { type: 'restore', data: serverCopy() })
    expect(restored.session.syncDirty).toBe(true)

    pushOk(4)
    pullCurrent(4, restored.data.clinic.id)
    const result = await run({ document: restored.data, dirty: restored.session.syncDirty })

    expect(result.outcome).toEqual({ type: 'pushed', version: 4 })
    expect(mockedPush).toHaveBeenCalledTimes(1)
    expect(pushedCall(0)[1].serverVersion).toBe(3)
    expect(pushedCall(0)[3]).toMatchObject({ owners: [owner] })
  })

  it('with sync off, restore behaves as before (no config, still replaces)', () => {
    const localOnly: Store = { data: document(), session: { ...initialSession } }
    const restored = reducer(localOnly, { type: 'restore', data: serverCopy() })
    expect(restored.data.owners).toEqual([owner])
    expect(restored.session.syncConfig).toBeUndefined()
  })
})

describe('runSync — refusals', () => {
  it('turns a stale push into a conflict that carries the server copy', async () => {
    mockedPush.mockResolvedValueOnce({ ok: false, reason: 'conflict', version: 6 } satisfies PushResult)
    pullCopy(serverCopy(), 6)
    const result = await run({ dirty: true })

    expect(result.outcome).toMatchObject({ type: 'conflict', version: 6, document: { owners: [owner] } })
    // The local bookkeeping is untouched: the device still sits on version 3
    // with its change pending.
    expect(result.meta).toEqual(metaAt(3, true))
    expect(mockedPull).toHaveBeenCalledWith(config, document().clinic.id, 0)
  })

  it('keeps the change pending when the server cannot be reached', async () => {
    mockedPush.mockResolvedValueOnce({ ok: false, reason: 'network' } satisfies PushResult)
    const offline = await run({ dirty: true, online: false })

    expect(offline.outcome).toEqual({ type: 'network', online: false })
    expect(offline.meta).toEqual(metaAt(3, true))
    expect(mockedPull).not.toHaveBeenCalled()
  })

  it('reports a revoked device without touching the document', async () => {
    mockedPush.mockResolvedValueOnce({ ok: false, reason: 'revoked' } satisfies PushResult)
    const result = await run({ dirty: true })

    expect(result.outcome).toEqual({ type: 'revoked' })
    expect(result.meta).toEqual(metaAt(3, true))
  })

  it('surfaces a document the server will not accept', async () => {
    mockedPush.mockResolvedValueOnce({ ok: false, reason: 'invalid', message: 'document.stockMovements is required' } satisfies PushResult)
    const result = await run({ dirty: true })

    expect(result.outcome).toEqual({ type: 'invalid', message: 'document.stockMovements is required' })
  })
})

describe('runSync — a device with nothing pending', () => {
  it('pulls and reports up to date when nothing changed', async () => {
    pullCurrent(3)
    const result = await run()

    expect(result.outcome).toEqual({ type: 'up-to-date', version: 3 })
    expect(mockedPush).not.toHaveBeenCalled()
    expect(mockedPull).toHaveBeenCalledWith(config, document().clinic.id, 3)
  })

  it('adopts the newer copy another device pushed', async () => {
    pullCopy(serverCopy(), 6)
    const result = await run()

    expect(result.outcome).toMatchObject({ type: 'pulled', version: 6 })
    expect(result.meta).toEqual(metaAt(6))
  })

  it('refuses a copy this device cannot read', async () => {
    // The server refuses such a document on the way in; a corrupt copy must
    // still never reach the reducer on the way out.
    mockedPull.mockResolvedValueOnce({ version: 6, document: { clinic: { id: 'c-1' }, visits: 'corrupt' }, updatedAt: null } satisfies PullResult)
    const result = await run()

    expect(result.outcome.type).toBe('invalid')
    expect(result.meta).toEqual(metaAt(3))
  })
})

describe('runSync — resolving a conflict', () => {
  it('"Keep this device\'s version" pushes on top of the conflicting version', async () => {
    pushOk(7)
    pullCurrent(7)
    const result = await run({ dirty: true, resolution: { choice: 'local', version: 6 } })

    expect(pushedCall(0)[1].serverVersion).toBe(6)
    expect(result.outcome).toEqual({ type: 'pushed', version: 7 })
    expect(result.meta).toEqual(metaAt(7))
  })

  it('"Use the other device\'s version" takes the server copy whole, dropping local edits', async () => {
    pullCopy(serverCopy(), 6)
    const result = await run({ dirty: true, resolution: { choice: 'server', version: 6 } })

    expect(result.outcome).toMatchObject({ type: 'pulled', version: 6 })
    expect(result.meta).toEqual(metaAt(6))
    expect(mockedPush).not.toHaveBeenCalled()
    expect(mockedPull).toHaveBeenCalledWith(config, document().clinic.id, 0)
  })
})

const baseStore = (): Store => ({ data: document(), session: { ...initialSession } })

const connected = () => reducer(baseStore(), { type: 'syncConfigure', url: 'https://sync.test/', deviceName: ' Front desk ' })

/** A device that pushed version 3 while the server had moved to version 6. */
const conflicted = () => {
  const store = connected()
  return reducer(store, { type: 'syncSettled', outcome: { type: 'conflict', version: 6, document: serverCopy() }, sent: store.data })
}

/** The same store an instant after the server acknowledged everything. */
const syncedStore = (store: Store): Store => ({ data: store.data, session: { ...store.session, syncDirty: false } })

/** Another clinic that already lives on the server. */
const foreignClinic = (): ClinicState => ({ ...createEmptyClinicState(), clinic: { ...createEmptyClinicState().clinic, id: 'clinic-other', name: 'Baan Sathorn Animal Clinic', setupComplete: true }, owners: [owner] })

const firstTime = (overrides: Partial<SyncInput<ClinicState>> = {}) =>
  runSync({ config, meta: metaAt(0), document: local, dirty: true, online: true, adapter: clinicSyncAdapter, ...overrides })

/** The first call a new device makes: "which clinic does this server hold?" */
const askedWhichClinic = () => expect(mockedPull.mock.calls[0].slice(1)).toEqual([null, 0])

describe('runSync — a device meeting the server for the first time', () => {
  it('creates the clinic when the server is still empty', async () => {
    pullCurrent(0, null)
    pushOk(1)
    pullCurrent(1)
    const result = await firstTime()

    askedWhichClinic()
    expect(result.outcome).toEqual({ type: 'pushed', version: 1 })
    expect(pushedCall(0)[1].serverVersion).toBe(0)
  })

  it('joins the clinic on the server when this device has recorded nothing yet', async () => {
    pullCopy(serverCopy(), 4)
    const result = await firstTime({ document: createEmptyClinicState() })

    askedWhichClinic()
    expect(result.outcome).toMatchObject({ type: 'pulled', version: 4 })
    expect(result.meta).toEqual(metaAt(4))
    expect(mockedPush).not.toHaveBeenCalled()
  })

  it('never uploads a second clinic beside the first', async () => {
    pullCopy(foreignClinic(), 4, 'clinic-other')
    const result = await firstTime({ document: serverCopy() })

    expect(result.outcome.type).toBe('invalid')
    expect(result.outcome).toMatchObject({ message: expect.stringContaining('Baan Sathorn Animal Clinic') })
    expect(result.meta).toEqual(metaAt(0))
    expect(mockedPush).not.toHaveBeenCalled()
  })

  it('carries on when the server already holds this very clinic, leaving the version check to decide', async () => {
    // A reinstalled device: same clinic id, local records the server may not have.
    pullCopy(serverCopy(), 4)
    mockedPush.mockResolvedValueOnce({ ok: false, reason: 'conflict', version: 4 } satisfies PushResult)
    pullCopy(serverCopy(), 4)
    const result = await firstTime({ document: serverCopy() })

    expect(mockedPush).toHaveBeenCalledTimes(1)
    expect(result.outcome).toMatchObject({ type: 'conflict', version: 4 })
  })

  it('stops when the server will not say which clinic it holds', async () => {
    mockedPull.mockResolvedValueOnce({ ok: false, reason: 'invalid', message: 'more than one clinic' } satisfies PullFailure)
    const refused = await firstTime()
    expect(refused.outcome).toEqual({ type: 'invalid', message: 'more than one clinic' })
    expect(mockedPush).not.toHaveBeenCalled()

    mockedPull.mockResolvedValueOnce({ ok: false, reason: 'network' } satisfies PullFailure)
    expect((await firstTime()).outcome).toEqual({ type: 'network', online: true })
  })

  it('skips the question once the device has matched the server', async () => {
    pullCurrent(3)
    await run()
    expect(mockedPull.mock.calls[0][1]).toBe(local.clinic.id)
  })

  it('reads an explicitly named clinic before touching it', async () => {
    const other: ClinicState = { ...serverCopy(), clinic: { ...local.clinic, id: 'clinic-other' } }
    pullCopy(other, 5, 'clinic-other')
    const result = await runSync({ config: { ...config, clinicId: 'clinic-other' }, meta: metaAt(0), document: local, dirty: true, online: true, adapter: clinicSyncAdapter })

    expect(mockedPull).toHaveBeenCalledWith({ ...config, clinicId: 'clinic-other' }, 'clinic-other', 0)
    expect(result.outcome).toMatchObject({ type: 'pulled', version: 5 })
    expect(mockedPush).not.toHaveBeenCalled()
  })
})

describe('reducer — connecting', () => {
  it('refuses an address that is not a URL', () => {
    const next = reducer(baseStore(), { type: 'syncConfigure', url: 'sync.example.com', deviceName: '' })

    expect(next.session.syncConfig).toBeUndefined()
    expect(next.session.syncStatus).toBe('disabled')
    expect(next.session.lastRejection).toMatchObject({ code: 'sync.invalid_url' })
  })

  it('connects and marks the local document for upload', () => {
    const next = connected()

    expect(next.session).toMatchObject({
      syncStatus: 'pending',
      syncDirty: true,
      syncConfig: { url: 'https://sync.test/', deviceName: 'Front desk' },
    })
  })

  it('renaming the device does not mark an unchanged document dirty', () => {
    const synced = { ...connected().session, syncDirty: false }
    const next = reducer({ data: connected().data, session: synced }, { type: 'syncConfigure', url: 'https://sync.test/', deviceName: 'Back office' })

    expect(next.session.syncConfig?.deviceName).toBe('Back office')
    expect(next.session.syncDirty).toBe(false)
  })

  it('turning sync off keeps every record and forgets the connection', () => {
    const store = connected()
    const next = reducer(store, { type: 'syncDisable' })

    expect(next.session.syncConfig).toBeUndefined()
    expect(next.session.syncStatus).toBe('disabled')
    expect(next.data).toBe(store.data)
  })

  it('ignores sync triggers while sync is off', () => {
    const store = baseStore()
    expect(reducer(store, { type: 'syncRequest' })).toBe(store)
  })
})

describe('reducer — settled cycles', () => {
  it('a pushed cycle acknowledges the document', () => {
    const store = connected()
    const next = reducer(store, { type: 'syncSettled', outcome: { type: 'pushed', version: 4 }, sent: store.data })

    expect(next.session).toMatchObject({ syncStatus: 'synced', syncDirty: false, serverVersion: 4 })
    expect(next.session.syncedAt).toBeDefined()
  })

  it('never acknowledges an edit made while the cycle was running', () => {
    const store = connected()
    const edited = reducer(store, { type: 'ownerCreate', owner })
    const next = reducer(edited, { type: 'syncSettled', outcome: { type: 'pushed', version: 4 }, sent: store.data })

    expect(next.session).toMatchObject({ syncStatus: 'pending', syncDirty: true })
    expect(next.data.owners).toHaveLength(1)
  })

  it('adopts a pulled copy over a document that stayed still', () => {
    const store = connected()
    const next = reducer(store, { type: 'syncSettled', outcome: { type: 'pulled', version: 6, document: serverCopy() }, sent: store.data })

    expect(next.data.owners).toHaveLength(1)
    expect(next.session).toMatchObject({ syncStatus: 'synced', syncDirty: false, serverVersion: 6, saveStatus: 'idle' })
  })

  it('never adopts a pulled copy over a newer local edit', () => {
    const store = connected()
    const edited = reducer(store, { type: 'ownerCreate', owner: { ...owner, id: 'o-local' } })
    const next = reducer(edited, { type: 'syncSettled', outcome: { type: 'pulled', version: 6, document: serverCopy() }, sent: store.data })

    expect(next.data.owners.map((row) => row.id)).toEqual(['o-local'])
    expect(next.session).toMatchObject({ syncStatus: 'pending', syncDirty: true })
  })

  it('keeps the change pending through offline, failed and revoked states', () => {
    const store = connected()
    const offline = reducer(store, { type: 'syncSettled', outcome: { type: 'network', online: false }, sent: store.data })
    expect(offline.session).toMatchObject({ syncStatus: 'offline', syncDirty: true })

    const failed = reducer(store, { type: 'syncSettled', outcome: { type: 'network', online: true }, sent: store.data })
    expect(failed.session.syncStatus).toBe('failed')

    const revoked = reducer(store, { type: 'syncSettled', outcome: { type: 'revoked' }, sent: store.data })
    expect(revoked.session).toMatchObject({ syncStatus: 'revoked', syncDirty: true })
    // A revoked device stops asking; the server would only refuse again.
    expect(reducer(revoked, { type: 'syncRequest' })).toBe(revoked)
  })
})

describe('reducer — conflicts', () => {
  it('records the conflict and leaves the local document alone', () => {
    const next = conflicted()

    expect(next.session).toMatchObject({ syncStatus: 'conflict', syncDirty: true, syncConflict: { version: 6 } })
    expect(next.data.owners).toHaveLength(0)
  })

  it('"keep this device" queues a deliberate overwrite', () => {
    const next = reducer(conflicted(), { type: 'syncResolve', choice: 'local' })

    expect(next.session).toMatchObject({
      syncStatus: 'pending',
      syncDirty: true,
      syncConflict: undefined,
      syncResolution: { choice: 'local', version: 6 },
    })
  })

  it('"use the other device" queues a pull that drops local edits', () => {
    const next = reducer(conflicted(), { type: 'syncResolve', choice: 'server' })

    expect(next.session).toMatchObject({
      syncStatus: 'pending',
      syncDirty: false,
      syncResolution: { choice: 'server', version: 6 },
    })
  })

  it('refuses to resolve a conflict that does not exist', () => {
    const next = reducer(connected(), { type: 'syncResolve', choice: 'local' })

    expect(next.session).toMatchObject({ syncStatus: 'pending', lastRejection: { code: 'sync.no_conflict' } })
  })
})

describe('reducer — every edit is an unacknowledged change', () => {
  it('an audited commit marks the document dirty', () => {
    expect(reducer(syncedStore(connected()), { type: 'ownerCreate', owner }).session.syncDirty).toBe(true)
  })

  it('a visit draft edit marks the document dirty, although it is not audited', () => {
    let store = syncedStore(connected())
    store = reducer(store, { type: 'ownerCreate', owner })
    store = reducer(store, { type: 'patientCreate', ownerId: owner.id, patient: { name: 'Moo Daeng', species: 'Dog', breed: '', sex: 'Male', birthDate: '' } })
    const visit = newVisit('v-1', store.data.patients[0].id, '2026-12-08T09:00:00.000Z')
    store = reducer(store, { type: 'visitStart', visit })

    const next = reducer(syncedStore(store), { type: 'visitPatch', visitId: 'v-1', patch: { cc: 'Vomiting' } })

    expect(next.data.visits[0].cc).toBe('Vomiting')
    expect(next.data.audit.some((event) => event.action === 'visit.patch')).toBe(false)
    expect(next.session.syncDirty).toBe(true)
  })

  it('a refused action leaves the document clean', () => {
    const store = syncedStore(connected())
    const next = reducer(store, { type: 'visitStart', visit: newVisit('v-missing', 'p-missing', '2026-12-08T09:00:00.000Z') })

    expect(next.session.lastRejection).toMatchObject({ code: 'patient.not_found' })
    expect(next.session.syncDirty).toBe(false)
  })

  it('boot restores an unacknowledged change after a restart', () => {
    const next = reducer(baseStore(), { type: 'hydrate', data: document(), syncConfig: config, unsynced: true, deviceId: 'dev-1' })

    expect(next.session).toMatchObject({ syncConfig: config, syncDirty: true, syncDeviceId: 'dev-1' })
  })
})
