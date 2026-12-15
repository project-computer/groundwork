import { describe, expect, it } from 'vitest'
import { createRunSync, documentFingerprint, type SyncAdapter, type SyncTransport } from '../engine'
import type { PullResult, PushResult, SyncConfig, SyncMeta } from '../types'

/**
 * Port-contract tests (Phase 1, ADR-0044): the sync engine runs against an
 * in-memory fake transport — the same seam a mobile Expo transport plugs
 * into in Phase 2. No HTTP, no mocks of internals.
 */

interface TinyDoc {
  id: string
  values: number[]
}

const adapter: SyncAdapter<TinyDoc> = {
  describe: (document) => ({ id: document.id, name: document.id, payload: document, empty: document.values.length === 0 }),
  read: (payload) => {
    if (!payload || typeof payload !== 'object') return null
    const candidate = payload as Partial<TinyDoc>
    return typeof candidate.id === 'string' && Array.isArray(candidate.values) ? (candidate as TinyDoc) : null
  },
}

const config: SyncConfig = { url: 'https://sync.invalid', deviceName: 'test-device' }

const fakeServer = () => {
  let version = 0
  let stored: TinyDoc | null = null
  const transport: SyncTransport = {
    pullDocument: async (_config, clinicId, since): Promise<PullResult | { ok: false; reason: 'network' | 'revoked' | 'invalid'; message?: string }> => {
      if (stored === null) return { version: 0, document: null, updatedAt: null, clinicId: null }
      if (since >= version) return { version, document: null, updatedAt: null, clinicId: stored.id }
      return { version, document: stored, updatedAt: null, clinicId: clinicId ?? stored.id }
    },
    pushDocument: async (_config, meta, _requestId, document): Promise<PushResult> => {
      if (meta.serverVersion !== version) return { ok: false, reason: 'conflict', version }
      stored = document as TinyDoc
      version += 1
      return { ok: true, version, duplicate: false }
    },
  }
  return { transport, state: () => ({ version, stored }) }
}

const meta = (serverVersion: number, dirty: boolean): SyncMeta => ({ deviceId: 'device-1', serverVersion, dirty })

describe('documentFingerprint (FingerprintPort semantics)', () => {
  it('is stable for the same document and changes with content', () => {
    const doc = { id: 'c1', values: [1, 2] }
    expect(documentFingerprint(doc)).toBe(documentFingerprint({ id: 'c1', values: [1, 2] }))
    expect(documentFingerprint(doc)).not.toBe(documentFingerprint({ id: 'c1', values: [1, 3] }))
  })
})

describe('createRunSync with a fake transport', () => {
  it('pushes a dirty document against the seen version', async () => {
    const server = fakeServer()
    const runSync = createRunSync(server.transport)
    const result = await runSync({ config, meta: meta(0, true), document: { id: 'c1', values: [1] }, dirty: true, online: true, adapter })
    expect(result.outcome).toEqual({ type: 'pushed', version: 1 })
    expect(result.meta).toEqual({ deviceId: 'device-1', serverVersion: 1, dirty: false })
    expect(server.state()).toEqual({ version: 1, stored: { id: 'c1', values: [1] } })
  })

  it('surfaces an explicit conflict instead of merging when the server moved', async () => {
    const server = fakeServer()
    const runSync = createRunSync(server.transport)
    await runSync({ config, meta: meta(0, true), document: { id: 'c1', values: [1] }, dirty: true, online: true, adapter })
    // Another device advances the server to v2.
    await runSync({ config, meta: meta(1, true), document: { id: 'c1', values: [1, 2] }, dirty: true, online: true, adapter })
    // This device is still based on v1 and pushes: conflict, server copy attached.
    const result = await runSync({ config, meta: meta(1, true), document: { id: 'c1', values: [9] }, dirty: true, online: true, adapter })
    expect(result.outcome).toEqual({ type: 'conflict', version: 2, document: { id: 'c1', values: [1, 2] } })
  })

  it('adopts the server document on a fresh empty device', async () => {
    const server = fakeServer()
    const runSync = createRunSync(server.transport)
    await runSync({ config, meta: meta(0, true), document: { id: 'c1', values: [1] }, dirty: true, online: true, adapter })
    const fresh = createRunSync(server.transport)
    const result = await fresh({ config, meta: meta(0, false), document: { id: 'c1', values: [] }, dirty: false, online: true, adapter })
    expect(result.outcome).toEqual({ type: 'pulled', version: 1, document: { id: 'c1', values: [1] } })
  })
})
