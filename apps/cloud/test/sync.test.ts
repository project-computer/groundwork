import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { CHUNK_CHARS } from '../src/sync/chunks.ts'
import {
  REVISIONS_KEPT,
  deviceByToken,
  hashToken,
  listDevices,
  pullAnyDocument,
  pullDocument,
  pushDocument,
  registerDevice,
  revokeDevice,
  trimRevisions,
  type PushInput,
} from '../src/sync/store.ts'
import { clinicDocument, createDatabase } from './support.ts'

let nextRequest = 0
const push = (overrides: Partial<PushInput> = {}): PushInput => ({
  clinicId: 'clinic-1',
  deviceId: 'dev-1',
  deviceName: 'Front desk',
  baseVersion: 0,
  requestId: `request-${nextRequest++}`,
  document: clinicDocument(),
  ...overrides,
})

describe('the sync store over D1', () => {
  it('stores the first push as version 1 and serves it to a puller', async () => {
    const db = createDatabase()
    const document = clinicDocument()
    assert.deepEqual(await pushDocument(db, push({ document })), {
      kind: 'accepted',
      version: 1,
      duplicate: false,
    })

    const pulled = await pullDocument(db, 'clinic-1', 0)
    assert.equal(pulled.version, 1)
    assert.deepEqual(pulled.document, document)
    assert.ok(pulled.updatedAt)

    const unchanged = await pullDocument(db, 'clinic-1', 1)
    assert.equal(unchanged.version, 1)
    assert.equal(unchanged.document, null)
  })

  it('refuses a stale push instead of overwriting the server copy', async () => {
    const db = createDatabase()
    await pushDocument(db, push())
    await pushDocument(db, push({ baseVersion: 1, deviceId: 'dev-2' }))

    const stale = await pushDocument(db, push({ baseVersion: 1, document: clinicDocument('clinic-1', 'Stale') }))
    assert.deepEqual(stale, { kind: 'conflict', version: 2 })
    assert.equal((await pullDocument(db, 'clinic-1', 0)).version, 2)
  })

  it('answers a retried request id as the same request', async () => {
    const db = createDatabase()
    const input = push()
    const first = await pushDocument(db, input)
    const retry = await pushDocument(db, { ...input, document: clinicDocument('clinic-1', 'Changed') })
    assert.deepEqual(first, { kind: 'accepted', version: 1, duplicate: false })
    assert.deepEqual(retry, { kind: 'accepted', version: 1, duplicate: true })
    // The retry never rewrote the stored document.
    assert.equal(((await pullDocument(db, 'clinic-1', 0)).document as { clinic: { name: string } }).clinic.name, 'Test Clinic')
  })

  it('answers a first push with a non-zero base version as a conflict at 0', async () => {
    const db = createDatabase()
    assert.deepEqual(await pushDocument(db, push({ baseVersion: 3 })), { kind: 'conflict', version: 0 })
  })

  it('round-trips a document larger than one D1 row through chunks', async () => {
    const db = createDatabase()
    const document = clinicDocument()
    document.audit = Array.from({ length: 40 }, (_, index) => ({ id: `audit-${index}`, detail: '😀'.repeat(8_000) }))
    const size = JSON.stringify(document).length
    assert.ok(size > CHUNK_CHARS * 2, 'the fixture must span several chunks')

    await pushDocument(db, push({ document }))
    const pulled = await pullDocument(db, 'clinic-1', 0)
    assert.deepEqual(pulled.document, document)

    const { results } = await db
      .prepare(`SELECT chunk_index, content FROM clinic_chunks WHERE clinic_id = 'clinic-1' ORDER BY chunk_index`)
      .all<{ chunk_index: number; content: string }>()
    assert.ok((results?.length ?? 0) >= 2)
    assert.ok(results!.every((row) => row.content.length <= CHUNK_CHARS))
  })

  it('registers devices, rotates the token and scopes a token to its device', async () => {
    const db = createDatabase()
    const created = await registerDevice(db, 'clinic-1', 'dev-1', 'Front desk')
    assert.equal(created.kind, 'registered')
    if (created.kind !== 'registered') return
    const auth = await deviceByToken(db, await hashToken(created.registration.token))
    assert.deepEqual(auth, { clinicId: 'clinic-1', deviceId: 'dev-1', revoked: false })

    const rotated = await registerDevice(db, 'clinic-1', 'dev-1', 'Front desk 2')
    assert.equal(rotated.kind, 'registered')
    if (rotated.kind !== 'registered') return
    assert.notEqual(rotated.registration.token, created.registration.token)
    assert.equal(await deviceByToken(db, await hashToken(created.registration.token)), null)
  })

  it('revokes a device: its pushes stop and it cannot register again', async () => {
    const db = createDatabase()
    await pushDocument(db, push())
    assert.equal(await revokeDevice(db, 'clinic-1', 'dev-1'), true)
    assert.equal(await revokeDevice(db, 'clinic-1', 'missing'), false)
    assert.deepEqual(await pushDocument(db, push({ baseVersion: 1 })), { kind: 'revoked' })
    assert.deepEqual(await registerDevice(db, 'clinic-1', 'dev-1', 'Front desk'), { kind: 'revoked' })

    const devices = await listDevices(db, 'clinic-1')
    assert.equal(devices.length, 1)
    assert.equal(devices[0]!.revoked, true)
  })

  it('never guesses between clinics', async () => {
    const db = createDatabase()
    assert.deepEqual(await pullAnyDocument(db, 0), {
      kind: 'ok',
      result: { clinicId: null, version: 0, document: null, updatedAt: null },
    })

    await pushDocument(db, push())
    const single = await pullAnyDocument(db, 0)
    assert.equal(single.kind, 'ok')
    if (single.kind === 'ok') assert.equal(single.result.clinicId, 'clinic-1')

    await pushDocument(db, push({ clinicId: 'clinic-2', document: clinicDocument('clinic-2') }))
    assert.deepEqual(await pullAnyDocument(db, 0), { kind: 'ambiguous' })
  })

  it('trims old revisions and their chunks', async () => {
    const db = createDatabase()
    const big = clinicDocument()
    big.audit = [{ detail: 'x'.repeat(CHUNK_CHARS + 10) }]
    await pushDocument(db, push({ document: big }))
    for (let index = 1; index <= REVISIONS_KEPT; index++) {
      // Sequential on purpose: each push builds on the previous version.
      // oxlint-disable-next-line no-await-in-loop
      await pushDocument(db, push({ baseVersion: index }))
    }
    assert.equal(await trimRevisions(db), 1)
    const revision = await db.prepare(`SELECT COUNT(*) AS n FROM revisions`).first<{ n: number }>()
    const chunks = await db.prepare(`SELECT COUNT(*) AS n FROM revision_chunks`).first<{ n: number }>()
    assert.equal(Number(revision?.n), REVISIONS_KEPT)
    assert.equal(Number(chunks?.n), 0)
  })
})
