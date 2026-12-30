import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Mutation } from '@vetcare/sync-engine'
import {
  amendVisitOnServer,
  clearOutbox,
  conflictMutations,
  createClinicApi,
  discardRejectedMutations,
  drainClinicOutbox,
  enrolDevice,
  enqueueClinicMutations,
  finalizeVisitOnServer,
  listDevices,
  loadOutbox,
  loadSyncConfig,
  loadSyncMeta,
  pendingMutationCount,
  purgeOutboxForVisit,
  revokeDevice,
  saveSyncConfig,
  saveSyncMeta,
  syncErrorOutcome,
  type SyncConfig,
} from '../sync'

const config: SyncConfig = { url: 'https://sync.test/', token: 'secret', deviceName: 'Front desk' }

const fetchMock = vi.fn<typeof fetch>()

const respond = (status: number, body: unknown) =>
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }))

const mutation = (id: string, entityId: string, payload: Record<string, unknown> = { name: 'Nan', phone: '0810' }, entityType: Mutation['entity_type'] = 'owner'): Mutation => ({
  mutation_id: id,
  entity_type: entityType,
  entity_id: entityId,
  payload,
  client_timestamp: 1,
})

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  window.localStorage.clear()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('local sync bookkeeping', () => {
  it('round-trips the connection config and removes it when disabled', () => {
    expect(loadSyncConfig()).toBeNull()
    saveSyncConfig({ ...config, clinicId: 'c-1', deviceId: 'd-1' })
    expect(loadSyncConfig()).toEqual({ ...config, clinicId: 'c-1', deviceId: 'd-1' })
    saveSyncConfig(null)
    expect(loadSyncConfig()).toBeNull()
  })

  it('ignores malformed persisted config', () => {
    window.localStorage.setItem('vetcare:sync:config:v1', '{bad')
    expect(loadSyncConfig()).toBeNull()
    window.localStorage.setItem('vetcare:sync:config:v1', JSON.stringify({ url: '  ' }))
    expect(loadSyncConfig()).toBeNull()
  })

  it('creates and validates the per-device sync meta', () => {
    const created = loadSyncMeta()
    expect(created.deviceId).toBeTruthy()
    expect(created).toMatchObject({ serverVersion: 0, dirty: false })
    saveSyncMeta({ deviceId: 'dev-1', serverVersion: 7, dirty: true })
    expect(loadSyncMeta()).toEqual({ deviceId: 'dev-1', serverVersion: 7, dirty: true })
    window.localStorage.setItem('vetcare:sync:meta:v1', JSON.stringify({ deviceId: '', serverVersion: -4, dirty: 'yes' }))
    const repaired = loadSyncMeta()
    expect(repaired.deviceId).toBeTruthy()
    expect(repaired).toMatchObject({ serverVersion: 0, dirty: false })
  })
})

describe('entity outbox', () => {
  it('filters malformed rows when loading', () => {
    window.localStorage.setItem('vetcare:sync:outbox:v1', JSON.stringify([{ junk: true }, mutation('m-1', 'e-1')]))
    expect(loadOutbox().map((row) => row.mutation_id)).toEqual(['m-1'])
  })

  it('coalesces unsent updates for the same entity and keeps distinct entities separate', () => {
    enqueueClinicMutations([mutation('m-1', 'e-1', { name: 'Nan', phone: '0810' })])
    enqueueClinicMutations([mutation('m-2', 'e-1', { name: 'Nok' }), mutation('m-3', 'e-2', { name: 'Other' })])
    const rows = loadOutbox()
    expect(rows).toHaveLength(2)
    const first = rows.find((row) => row.entity_id === 'e-1')!
    expect(first.payload).toEqual({ name: 'Nok', phone: '0810' })
    expect(first.client_timestamp).toBe(1)
  })

  it('merges visit section clears instead of letting stale fields win', () => {
    enqueueClinicMutations([mutation('m-1', 'v-1', { section: 'plan', plan: 'x', follow_up_date: '2026-12-01' }, 'visit_section')])
    enqueueClinicMutations([mutation('m-2', 'v-1', { section: 'plan', plan: 'y', clear_follow_up_date: true }, 'visit_section')])
    expect(loadOutbox()[0].payload).toEqual({ section: 'plan', plan: 'y', clear_follow_up_date: true })
  })

  it('does not coalesce deletes or rows already sent', () => {
    enqueueClinicMutations([mutation('m-1', 'e-1', { deleted: true })])
    enqueueClinicMutations([mutation('m-2', 'e-1', { name: 'Nan' })])
    expect(loadOutbox().map((row) => row.mutation_id)).toEqual(['m-1', 'm-2'])
  })

  it('ignores duplicate mutation ids, counts pending and purges discarded visits', () => {
    enqueueClinicMutations([mutation('m-1', 'v-1'), mutation('m-1', 'v-1'), mutation('m-2', 't-1', { visit_id: 'v-1' }), mutation('m-3', 'p-1')])
    expect(loadOutbox()).toHaveLength(3)
    expect(pendingMutationCount()).toBe(3)
    purgeOutboxForVisit('v-1')
    expect(loadOutbox().map((row) => row.mutation_id)).toEqual(['m-3'])
    clearOutbox()
    expect(loadOutbox()).toEqual([])
  })

  it('keeps rejected rows for review until discarded', async () => {
    enqueueClinicMutations([mutation('m-1', 'v-1', { cc: 'x' }, 'visit_section'), mutation('m-2', 'e-2')])
    respond(200, {
      results: [
        { mutation_id: 'm-1', status: 'rejected', code: 'VISIT_LOCKED', message: 'visit is finalized' },
        { mutation_id: 'm-2', status: 'applied', code: null, message: null },
      ],
      server_time: '2026-12-08T00:00:00Z',
    })
    const outcome = await drainClinicOutbox(createClinicApi(config))
    expect(outcome).toEqual({ kind: 'done', applied: 1, duplicates: 0, rejected: 1 })
    expect(pendingMutationCount()).toBe(0)
    expect(conflictMutations()).toEqual([{ mutationId: 'm-1', entityType: 'visit_section', entityId: 'v-1', code: 'VISIT_LOCKED', message: 'visit is finalized' }])
    discardRejectedMutations()
    expect(loadOutbox()).toEqual([])
  })

  it('retries duplicates as accepted and removes them from the outbox', async () => {
    enqueueClinicMutations([mutation('m-1', 'e-1')])
    respond(200, { results: [{ mutation_id: 'm-1', status: 'duplicate', code: null, message: null }], server_time: '2026-12-08T00:00:00Z' })
    expect(await drainClinicOutbox(createClinicApi(config))).toEqual({ kind: 'done', applied: 0, duplicates: 1, rejected: 0 })
    expect(loadOutbox()).toEqual([])
  })

  it('reports network and auth failures without dropping queued work', async () => {
    enqueueClinicMutations([mutation('m-1', 'e-1')])
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    expect(await drainClinicOutbox(createClinicApi(config))).toEqual({ kind: 'network' })
    expect(loadOutbox()).toHaveLength(1)
    expect(loadOutbox()[0].status).toBe('failed')

    // A failed network row is retried immediately once back online (next_attempt_at is now).
    fetchMock.mockReset()
    respond(401, { code: 'UNAUTHORIZED', message: 'bad token' })
    expect(await drainClinicOutbox(createClinicApi(config))).toEqual({ kind: 'revoked' })
    expect(loadOutbox()).toHaveLength(1)
  })

  it('maps a batch validation error to invalid', async () => {
    enqueueClinicMutations([mutation('m-1', 'e-1')])
    respond(422, { code: 'VALIDATION', message: 'payload invalid' })
    expect(await drainClinicOutbox(createClinicApi(config))).toEqual({ kind: 'invalid', message: 'payload invalid' })
  })

  it('drains more than one batch', async () => {
    const many = Array.from({ length: 101 }, (_, index) => mutation(`m-${index}`, `e-${index}`))
    enqueueClinicMutations(many)
    fetchMock.mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body)) as { mutations: Array<{ mutation_id: string }> }
      return new Response(
        JSON.stringify({
          results: body.mutations.map((row) => ({ mutation_id: row.mutation_id, status: 'applied', code: null, message: null })),
          server_time: '2026-12-08T00:00:00Z',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    })
    const outcome = await drainClinicOutbox(createClinicApi(config))
    expect(outcome).toEqual({ kind: 'done', applied: 101, duplicates: 0, rejected: 0 })
    expect(loadOutbox()).toEqual([])
  })

  it('turns an auth error into the revoked outcome', () => {
    expect(syncErrorOutcome({ status: 401, code: 'UNAUTHORIZED', message: 'nope' }, true)).toEqual({ type: 'revoked' })
  })
})

describe('enrolment and device management', () => {
  it('exchanges the enrolment token for a device token', async () => {
    respond(200, { device_id: 'dev-1', clinic_id: 'c-1', device_token: 'vt_device' })
    await expect(enrolDevice('https://sync.test/', ' Front desk ', ' enroll-token ')).resolves.toEqual({
      ok: true,
      deviceId: 'dev-1',
      clinicId: 'c-1',
      token: 'vt_device',
    })
    const [url, init] = fetchMock.mock.calls[0]
    expect(String(url)).toBe('https://sync.test/v1/devices/enrol')
    expect(init?.method).toBe('POST')
    expect(JSON.parse(String(init?.body))).toEqual({ enrolment_token: 'enroll-token', device_name: 'Front desk' })
  })

  it('validates input before calling the network and explains refusals', async () => {
    expect(await enrolDevice('sync.test', 'Front desk', 'token')).toMatchObject({ ok: false })
    expect(await enrolDevice('http://sync.example.com', 'Front desk', 'token')).toMatchObject({ ok: false, message: expect.stringContaining('https://') })
    expect(await enrolDevice('https://user:pass@sync.test', 'Front desk', 'token')).toMatchObject({ ok: false })
    expect(await enrolDevice('https://sync.test', '', 'token')).toMatchObject({ ok: false })
    expect(await enrolDevice('https://sync.test', 'Front desk', '')).toMatchObject({ ok: false })
    expect(fetchMock).not.toHaveBeenCalled()

    respond(401, { code: 'UNAUTHORIZED', message: 'no' })
    expect(await enrolDevice('https://sync.test', 'Front desk', 'bad')).toMatchObject({ ok: false, message: expect.stringContaining('refused') })
    respond(429, { code: 'RATE_LIMITED', message: 'slow down' })
    expect(await enrolDevice('https://sync.test', 'Front desk', 'bad')).toMatchObject({ ok: false, message: expect.stringContaining('Too many') })
    respond(500, { code: 'INTERNAL', message: 'boom' })
    expect(await enrolDevice('https://sync.test', 'Front desk', 'bad')).toEqual({ ok: false, message: 'boom' })
    fetchMock.mockRejectedValueOnce(new TypeError('down'))
    expect(await enrolDevice('https://sync.test', 'Front desk', 'bad')).toMatchObject({ ok: false, message: expect.stringContaining('could not be reached') })
  })

  it('lists and revokes devices in the clinic', async () => {
    respond(200, [
      { id: 'd-1', name: 'Front desk', enrolled_at: '2026-12-08T00:00:00Z', last_seen_at: '2026-12-08T01:00:00Z', revoked_at: null },
      { id: 'd-2', name: 'Back office', enrolled_at: '2026-12-08T00:00:00Z', last_seen_at: '2026-12-08T01:00:00Z', revoked_at: '2026-12-08T02:00:00Z' },
    ])
    const devices = await listDevices(config)
    expect(devices).toEqual([
      { deviceId: 'd-1', name: 'Front desk', registeredAt: '2026-12-08T00:00:00Z', lastSeenAt: '2026-12-08T01:00:00Z', revoked: false },
      { deviceId: 'd-2', name: 'Back office', registeredAt: '2026-12-08T00:00:00Z', lastSeenAt: '2026-12-08T01:00:00Z', revoked: true },
    ])
    expect(fetchMock.mock.calls[0][1]?.headers).toEqual({ Authorization: 'Bearer secret' })

    respond(200, {})
    expect(await revokeDevice(config, 'd-2')).toBe(true)
    expect(String(fetchMock.mock.calls.at(-1)?.[0])).toBe('https://sync.test/v1/devices/d-2')
    expect(fetchMock.mock.calls.at(-1)?.[1]?.method).toBe('DELETE')

    respond(403, { code: 'FORBIDDEN' })
    expect(await revokeDevice(config, 'd-2')).toBe(false)
    fetchMock.mockRejectedValueOnce(new TypeError('down'))
    expect(await listDevices(config)).toBeNull()
  })
})

describe('online visit lifecycle calls', () => {
  it('finalizes a visit and maps the response', async () => {
    respond(200, { id: 'v-1', finalized_at: '2026-12-08T10:00:00Z' })
    await expect(finalizeVisitOnServer(createClinicApi(config), 'v-1', 'author-1')).resolves.toEqual({ finalizedAt: '2026-12-08T10:00:00Z' })
    expect(fetchMock.mock.calls[0][0]).toBe('https://sync.test/v1/visits/v-1/finalize')
  })

  it('appends an amendment and maps the response', async () => {
    respond(200, { id: 'a-1', visit_id: 'v-1', author_id: 'author-1', reason: 'typo', content: 'fixed', created_at: '2026-12-08T10:05:00Z' })
    await expect(
      amendVisitOnServer(createClinicApi(config), 'v-1', { id: 'a-1', authorId: 'author-1', reason: 'typo', content: 'fixed' }),
    ).resolves.toEqual({ id: 'a-1', visitId: 'v-1', authorId: 'author-1', reason: 'typo', content: 'fixed', createdAt: '2026-12-08T10:05:00Z' })
    const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body)) as Record<string, unknown>
    expect(body).toEqual({ id: 'a-1', author_id: 'author-1', reason: 'typo', content: 'fixed' })
  })
})
