import { beforeEach, describe, expect, it, jest } from '@jest/globals'
import type { SyncConfig, SyncMeta } from '@clinic-core/sync/transport'
import { listDevices, pullDocument, pushDocument, registerDevice } from '../transport'

const config: SyncConfig = { url: 'https://sync.test', token: 'vt_test', deviceName: 'Phone' }
const meta: SyncMeta = { deviceId: 'dev-1', serverVersion: 3, dirty: true }

const mockFetch = (status: number, body: Record<string, unknown>) => {
  globalThis.fetch = jest.fn(async () => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  })) as unknown as typeof fetch
}

beforeEach(() => {
  jest.restoreAllMocks()
})

describe('mobile transport (same contract as desktop)', () => {
  it('registers a device and returns the one-time token', async () => {
    mockFetch(200, { deviceId: 'dev-1', name: 'Phone', token: 'vt_new' })
    const result = await registerDevice({ ...config, token: 'admin-secret' }, 'clinic-1', 'dev-1', 'Phone')
    expect(result).toEqual({ ok: true, registration: { deviceId: 'dev-1', name: 'Phone', token: 'vt_new' } })
  })

  it('maps a 409 push to a version conflict with the server version', async () => {
    mockFetch(409, { error: 'version_conflict', message: 'conflict', version: 7 })
    const result = await pushDocument(config, meta, 'req-1', { clinic: { id: 'clinic-1' } })
    expect(result).toEqual({ ok: false, reason: 'conflict', version: 7 })
  })

  it('maps a 401 pull to a correctable invalid-token failure, not revoked', async () => {
    mockFetch(401, { error: 'unauthorized', message: 'bad token' })
    const result = await pullDocument(config, 'clinic-1', 0)
    expect('ok' in result && result.ok === false).toBe(true)
    if ('ok' in result && !result.ok) expect(result.reason).toBe('invalid')
  })

  it('pulls a newer document and lists devices', async () => {
    mockFetch(200, { clinicId: 'clinic-1', version: 4, document: { clinic: { id: 'clinic-1' } }, updatedAt: null })
    const pulled = await pullDocument(config, 'clinic-1', 3)
    expect(pulled).toMatchObject({ version: 4, clinicId: 'clinic-1' })
    mockFetch(200, { devices: [{ deviceId: 'dev-1', name: 'Phone', registeredAt: 'x', lastSeenAt: 'y', revoked: false }] })
    const devices = await listDevices(config, 'clinic-1')
    expect(devices).toHaveLength(1)
  })
})
