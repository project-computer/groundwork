import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createEmptyClinicState, type ClinicState } from '@/shared/domain/types'
import { defaultSyncKeys, listDevices, loadSyncConfig, loadSyncMeta, pharmacySyncKeys, pullDocument, pushDocument, registerDevice, revokeDevice, saveSyncConfig, saveSyncMeta, type SyncConfig, type SyncMeta } from '../sync'

/**
 * The transport's wire contract with the sync server. The request built here
 * must match what `apps/sync-server` accepts — its tests pin the same shape
 * from the other side — so a rename on either side fails a test.
 *
 * `fetch` is the only thing stubbed: everything up to the wire is real.
 */

const config: SyncConfig = { url: 'https://sync.test/', token: 'secret', deviceName: 'Front desk' }
const meta: SyncMeta = { deviceId: 'dev-1', serverVersion: 3, dirty: true }
const document: ClinicState = createEmptyClinicState()

const fetchMock = vi.fn<typeof fetch>()

const respond = (status: number, body: unknown) => fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }))

/** What the transport handed to fetch: a URL string plus the request options. */
const sentUrl = () => String(fetchMock.mock.calls[0][0])
const sentInit = () => fetchMock.mock.calls[0][1] as RequestInit
const sentHeaders = () => Object.fromEntries(new Headers(sentInit().headers))
const sentBody = () => JSON.parse(sentInit().body as string) as Record<string, unknown>

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  window.localStorage.clear()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('pushDocument', () => {
  it('posts the whole document with the device, its base version and the request id', async () => {
    respond(200, { version: 4, duplicate: false })

    const result = await pushDocument(config, meta, 'req-1', document)

    expect(result).toEqual({ ok: true, version: 4, duplicate: false })
    expect(sentInit().method).toBe('POST')
    // The configured trailing slash never produces a double slash.
    expect(sentUrl()).toBe('https://sync.test/v1/sync/push')
    // Header names are case-insensitive on the wire; Headers lowercases them.
    expect(sentHeaders()).toMatchObject({ 'content-type': 'application/json', authorization: 'Bearer secret' })
    expect(sentBody()).toEqual({
      clinicId: document.clinic.id,
      deviceId: 'dev-1',
      deviceName: 'Front desk',
      baseVersion: 3,
      requestId: 'req-1',
      document,
    })
  })

  it('omits the Authorization header when no token is configured', async () => {
    respond(200, { version: 4, duplicate: false })
    await pushDocument({ ...config, token: undefined }, meta, 'req-1', document)
    expect(sentHeaders()).not.toHaveProperty('authorization')
  })

  it('maps every server answer to a result the cycle can act on', async () => {
    respond(200, { version: 4, duplicate: true })
    expect(await pushDocument(config, meta, 'req-1', document)).toEqual({ ok: true, version: 4, duplicate: true })

    respond(409, { error: 'version_conflict', version: 6, message: 'stale' })
    expect(await pushDocument(config, meta, 'req-1', document)).toEqual({ ok: false, reason: 'conflict', version: 6 })

    respond(403, { error: 'device_revoked', message: 'revoked' })
    expect(await pushDocument(config, meta, 'req-1', document)).toEqual({ ok: false, reason: 'revoked' })

    // A 403 that is not a revocation (e.g. device_mismatch) is correctable, not terminal (BUG-21).
    respond(403, { error: 'device_mismatch', message: 'device does not belong to this clinic' })
    expect(await pushDocument(config, meta, 'req-1', document)).toEqual({ ok: false, reason: 'invalid', message: 'device does not belong to this clinic' })

    respond(401, { error: 'unauthorized', message: 'bad token' })
    expect(await pushDocument(config, meta, 'req-1', document)).toMatchObject({ ok: false, reason: 'invalid' })

    respond(400, { error: 'invalid_document', message: 'document.audit must be an array' })
    expect(await pushDocument(config, meta, 'req-1', document)).toEqual({ ok: false, reason: 'invalid', message: 'document.audit must be an array' })

    respond(413, {})
    expect(await pushDocument(config, meta, 'req-1', document)).toEqual({ ok: false, reason: 'invalid', message: 'The clinic document is larger than the sync server accepts. Raise the server\u2019s SYNC_MAX_BODY_BYTES limit and sync again.' })
  })

  it('folds an unreachable server into a network result instead of throwing', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    expect(await pushDocument(config, meta, 'req-1', document)).toEqual({ ok: false, reason: 'network' })
  })

  it('reads an answer with no JSON body', async () => {
    fetchMock.mockResolvedValueOnce(new Response('Bad Gateway', { status: 502 }))
    expect(await pushDocument(config, meta, 'req-1', document)).toEqual({ ok: false, reason: 'invalid', message: 'The server refused the document (502).' })
  })
})

describe('pullDocument', () => {
  it('asks for everything newer than the version it last saw', async () => {
    respond(200, { version: 6, document, updatedAt: '2026-12-08T00:00:00Z', clinicId: document.clinic.id })

    const result = await pullDocument(config, document.clinic.id, 3)

    expect(result).toEqual({ version: 6, document, updatedAt: '2026-12-08T00:00:00Z', clinicId: document.clinic.id })
    expect(sentInit().method).toBe('GET')
    expect(sentUrl()).toBe(`https://sync.test/v1/sync/pull?clinicId=${document.clinic.id}&since=3`)
  })

  it('reports an unchanged document as null', async () => {
    respond(200, { version: 3, document: null, updatedAt: null, clinicId: 'c-1' })
    expect(await pullDocument(config, 'c-1', 3)).toEqual({ version: 3, document: null, updatedAt: null, clinicId: 'c-1' })
  })

  it('asks which clinic the server holds when no clinic is named', async () => {
    respond(200, { version: 0, document: null, updatedAt: null, clinicId: null })

    expect(await pullDocument(config, null, 0)).toEqual({ version: 0, document: null, updatedAt: null, clinicId: null })
    expect(sentUrl()).toBe('https://sync.test/v1/sync/pull?since=0')
  })

  it('treats a refused device and an unreachable server alike but distinctly', async () => {
    // 401 (bad/rotated token) is invalid, not revoked (BUG-21): only an
    // explicit device_revoked refusal is terminal.
    respond(401, { error: 'unauthorized' })
    expect(await pullDocument(config, 'c-1', 0)).toMatchObject({ ok: false, reason: 'invalid' })
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    expect(await pullDocument(config, 'c-1', 0)).toEqual({ ok: false, reason: 'network' })
  })

  it('carries the server reason when it refuses to answer', async () => {
    respond(409, { error: 'clinic_ambiguous', message: 'more than one clinic' })
    expect(await pullDocument(config, null, 0)).toEqual({ ok: false, reason: 'invalid', message: 'more than one clinic' })
  })
})

describe('devices', () => {
  it('lists the registered devices', async () => {
    const devices = [{ deviceId: 'dev-1', name: 'Front desk', registeredAt: 'a', lastSeenAt: 'b', revoked: false }]
    respond(200, { devices })

    expect(await listDevices(config, 'c-1')).toEqual(devices)
    expect(sentUrl()).toBe('https://sync.test/v1/sync/devices?clinicId=c-1')
  })

  it('returns null when the list cannot be fetched', async () => {
    respond(500, { error: 'internal' })
    expect(await listDevices(config, 'c-1')).toBeNull()
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    expect(await listDevices(config, 'c-1')).toBeNull()
  })

  it('revokes a device for the clinic', async () => {
    respond(200, { revoked: true })

    expect(await revokeDevice(config, 'c-1', 'dev 2')).toBe(true)
    expect(sentInit().method).toBe('POST')
    expect(sentUrl()).toBe('https://sync.test/v1/sync/devices/dev%202/revoke')
    expect(sentBody()).toEqual({ clinicId: 'c-1' })
  })

  it('reports a device the server does not know', async () => {
    respond(404, { error: 'device_not_found' })
    expect(await revokeDevice(config, 'c-1', 'ghost')).toBe(false)
  })
})

describe('registerDevice', () => {
  it('provisions this device and returns its one-time token', async () => {
    respond(200, { deviceId: 'dev-1', name: 'Front desk', token: 'vt_abc' })

    expect(await registerDevice(config, 'c-1', 'dev-1', 'Front desk')).toEqual({
      ok: true,
      registration: { deviceId: 'dev-1', name: 'Front desk', token: 'vt_abc' },
    })
    expect(sentInit().method).toBe('POST')
    expect(sentUrl()).toBe('https://sync.test/v1/sync/devices')
    expect(sentHeaders()).toMatchObject({ 'content-type': 'application/json', authorization: 'Bearer secret' })
    expect(sentBody()).toEqual({ clinicId: 'c-1', deviceId: 'dev-1', name: 'Front desk' })
  })

  it('maps every refusal to a reason the panel can show', async () => {
    respond(403, { error: 'admin_required', message: 'Only the administrator token can register devices.' })
    expect(await registerDevice(config, 'c-1', 'dev-1', 'Front desk')).toEqual({
      ok: false,
      reason: 'forbidden',
      message: 'Only the administrator token can register devices.',
    })

    respond(400, { error: 'device_required', message: 'deviceId is required.' })
    expect(await registerDevice(config, 'c-1', '', 'Front desk')).toEqual({ ok: false, reason: 'invalid', message: 'deviceId is required.' })

    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    expect(await registerDevice(config, 'c-1', 'dev-1', 'Front desk')).toEqual({ ok: false, reason: 'network' })
  })
})

describe('device bookkeeping', () => {
  it('creates a stable device id once and keeps it across restarts', () => {
    const first = loadSyncMeta()
    saveSyncMeta({ ...first, serverVersion: 7, dirty: true })

    const restarted = loadSyncMeta()

    expect(restarted.deviceId).toBe(first.deviceId)
    expect(restarted).toMatchObject({ serverVersion: 7, dirty: true })
  })

  it('discards corrupt bookkeeping instead of failing the app', () => {
    window.localStorage.setItem('vetcare:sync:meta:v1', '{not json')
    expect(loadSyncMeta()).toMatchObject({ serverVersion: 0, dirty: false })

    window.localStorage.setItem('vetcare:sync:meta:v1', JSON.stringify({ deviceId: '', serverVersion: -4, dirty: 'yes' }))
    expect(loadSyncMeta()).toMatchObject({ serverVersion: 0, dirty: false })
  })

  it('saves and restores the connection, and removes it when turned off', () => {
    expect(loadSyncConfig()).toBeNull()

    saveSyncConfig(config)
    expect(loadSyncConfig()).toEqual(config)

    saveSyncConfig(null)
    expect(loadSyncConfig()).toBeNull()
  })

  it('ignores a stored connection without an address', () => {
    window.localStorage.setItem('vetcare:sync:config:v1', JSON.stringify({ deviceName: 'Front desk' }))
    expect(loadSyncConfig()).toBeNull()
  })

  it('keeps the clinic and pharmacy bookkeeping in separate keys', () => {
    expect(defaultSyncKeys).not.toEqual(pharmacySyncKeys)

    saveSyncConfig(config, pharmacySyncKeys)
    saveSyncMeta({ ...loadSyncMeta(pharmacySyncKeys), serverVersion: 4 }, pharmacySyncKeys)

    expect(loadSyncConfig()).toBeNull()
    expect(loadSyncConfig(pharmacySyncKeys)).toEqual(config)
    expect(loadSyncMeta().serverVersion).toBe(0)
    expect(loadSyncMeta(pharmacySyncKeys).serverVersion).toBe(4)
  })
})

describe('pullDocument auth failures (BUG-21)', () => {
  it('maps 401 to invalid (bad token), never revoked', async () => {
    respond(401, { error: 'unauthorized', message: 'bad token' })
    const result = await pullDocument(config, document.clinic.id, 0)
    expect(result).toMatchObject({ ok: false, reason: 'invalid' })
  })

  it('maps explicit device_revoked 403 to revoked, other 403 to invalid', async () => {
    respond(403, { error: 'device_revoked', message: 'revoked' })
    expect(await pullDocument(config, document.clinic.id, 0)).toEqual({ ok: false, reason: 'revoked' })
    respond(403, { error: 'device_mismatch', message: 'nope' })
    expect(await pullDocument(config, document.clinic.id, 0)).toEqual({ ok: false, reason: 'invalid', message: 'nope' })
  })
})
