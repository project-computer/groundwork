import type { SyncConfig, SyncMeta } from '@groundwork/clinic-core'
import { mobileTransport, registerDeviceWithAdminToken } from '../transport'

/**
 * Contract tests for the mobile fetch transport: status→outcome mapping must
 * match the desktop transport exactly (protocol v1 parity), proven against
 * a fake fetch — no server, no device.
 */

const config: SyncConfig = { url: 'https://sync.example.test/', token: 'dev-token', deviceName: 'Phone' }
const meta: SyncMeta = { deviceId: 'device-1', serverVersion: 3, dirty: true }
const doc = { clinic: { id: 'clinic-1', name: 'Test' } }

const respond = (status: number, body: Record<string, unknown>) =>
  ({ status, json: async () => body }) as Response

const mockFetch = (impl: (url: string, init: RequestInit) => Promise<Response>) => {
  const fetchMock = jest.fn(impl)
  globalThis.fetch = fetchMock as unknown as typeof fetch
  return fetchMock
}

describe('mobile transport push mapping', () => {
  it('maps 200 to pushed version and sends baseVersion + fingerprint requestId', async () => {
    const fetchMock = mockFetch(async () => respond(200, { version: 4, duplicate: false }))
    const result = await mobileTransport.pushDocument(config, meta, 'fp-1', doc)
    expect(result).toEqual({ ok: true, version: 4, duplicate: false })
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://sync.example.test/v1/sync/push')
    const sent = JSON.parse(String(init.body)) as Record<string, unknown>
    expect(sent).toMatchObject({ clinicId: 'clinic-1', deviceId: 'device-1', baseVersion: 3, requestId: 'fp-1' })
  })

  it('maps 409 to conflict with the server version', async () => {
    mockFetch(async () => respond(409, { version: 7 }))
    expect(await mobileTransport.pushDocument(config, meta, 'fp', doc)).toEqual({ ok: false, reason: 'conflict', version: 7 })
  })

  it('maps 403 device_revoked to revoked, other 403 to invalid', async () => {
    mockFetch(async () => respond(403, { error: 'device_revoked' }))
    expect(await mobileTransport.pushDocument(config, meta, 'fp', doc)).toEqual({ ok: false, reason: 'revoked' })
    mockFetch(async () => respond(403, { message: 'nope' }))
    expect(await mobileTransport.pushDocument(config, meta, 'fp', doc)).toEqual({ ok: false, reason: 'invalid', message: 'nope' })
  })

  it('maps 401 to the correctable invalid-token message (not revoked)', async () => {
    mockFetch(async () => respond(401, {}))
    const result = await mobileTransport.pushDocument(config, meta, 'fp', doc)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.reason).toBe('invalid')
  })

  it('maps a network throw to network', async () => {
    mockFetch(async () => {
      throw new Error('offline')
    })
    expect(await mobileTransport.pushDocument(config, meta, 'fp', doc)).toEqual({ ok: false, reason: 'network' })
  })
})

describe('mobile transport pull mapping', () => {
  it('queries without clinicId for discovery and returns the document', async () => {
    const fetchMock = mockFetch(async () => respond(200, { version: 2, document: doc, updatedAt: null }))
    const result = await mobileTransport.pullDocument(config, null, 0)
    expect(String(fetchMock.mock.calls[0][0])).toContain('/pull?since=0')
    expect(result).toEqual({ version: 2, document: doc, updatedAt: null, clinicId: null })
  })

  it('maps pull 403 revoked distinctly from invalid', async () => {
    mockFetch(async () => respond(403, { error: 'device_revoked' }))
    expect(await mobileTransport.pullDocument(config, 'clinic-1', 0)).toEqual({ ok: false, reason: 'revoked' })
  })
})

describe('enrollment registration', () => {
  it('trades the admin token for a device token', async () => {
    mockFetch(async () => respond(200, { token: 'device-token-9', deviceId: 'device-1' }))
    const result = await registerDeviceWithAdminToken(
      { url: 'https://sync.example.test', token: 'admin-token', deviceName: 'Phone' },
      'clinic-1',
      'device-1',
      'Phone',
    )
    expect(result).toEqual({ ok: true, token: 'device-token-9', deviceId: 'device-1' })
  })

  it('maps a device_revoked refusal to the revoked message, not the admin-token one', async () => {
    mockFetch(async () => respond(403, { error: 'device_revoked', message: 'This device was revoked by an administrator.' }))
    const result = await registerDeviceWithAdminToken(
      { url: 'https://sync.example.test', token: 'admin-token', deviceName: 'Phone' },
      'clinic-1',
      'device-1',
      'Phone',
    )
    expect(result).toEqual({ ok: false, message: 'This device was revoked by an administrator.' })
  })

  it('refuses with a user-facing message when the admin token is rejected', async () => {
    mockFetch(async () => respond(401, {}))
    const result = await registerDeviceWithAdminToken(
      { url: 'https://sync.example.test', token: 'bad', deviceName: 'Phone' },
      'clinic-1',
      'device-1',
      'Phone',
    )
    expect(result.ok).toBe(false)
  })
})
