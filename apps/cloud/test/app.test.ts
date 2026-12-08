import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { handleRequest } from '../src/app.ts'
import type { Env } from '../src/env.ts'
import { clinicDocument, createDatabase } from './support.ts'

const createEnv = (options: { token?: string } = {}): Env => ({
  DB: createDatabase(),
  ASSETS: {
    fetch: async (request: Request) =>
      new Response(`asset:${new URL(request.url).pathname}`, {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      }),
  },
  ...(options.token ? { SYNC_TOKEN: options.token } : {}),
})

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` })
const jsonRequest = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  new Request(`https://clinic.test${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  })

const pushBody = (overrides: Record<string, unknown> = {}) => ({
  clinicId: 'clinic-1',
  deviceId: 'dev-1',
  deviceName: 'Front desk',
  baseVersion: 0,
  requestId: 'request-1',
  document: clinicDocument(),
  ...overrides,
})

describe('the Worker app', () => {
  it('answers /health and hardens every response', async () => {
    const response = await handleRequest(new Request('https://clinic.test/health'), createEnv())
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), { status: 'ok' })
    assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff')
    assert.match(response.headers.get('Content-Security-Policy') ?? '', /script-src 'self'/)
  })

  it('serves the static shell for everything that is not the API', async () => {
    const response = await handleRequest(new Request('https://clinic.test/patients'), createEnv())
    assert.equal(await response.text(), 'asset:/patients')
  })

  it('requires a bearer token for the sync API when one is configured', async () => {
    const env = createEnv({ token: 'admin-token' })
    const refused = await handleRequest(new Request('https://clinic.test/v1/sync/pull'), env)
    assert.equal(refused.status, 401)

    const accepted = await handleRequest(
      new Request('https://clinic.test/v1/sync/pull', { headers: bearer('admin-token') }),
      env,
    )
    assert.equal(accepted.status, 200)
  })

  it('runs the whole device lifecycle over HTTP', async () => {
    const env = createEnv({ token: 'admin-token' })
    const admin = bearer('admin-token')

    const pushed = await handleRequest(
      jsonRequest('/v1/sync/push', pushBody(), admin),
      env,
    )
    assert.deepEqual(await pushed.json(), { version: 1, duplicate: false })

    const pulled = await handleRequest(
      new Request('https://clinic.test/v1/sync/pull?clinicId=clinic-1&since=0', { headers: admin }),
      env,
    )
    assert.deepEqual((await pulled.json() as { document: unknown }).document, clinicDocument())

    const registered = await handleRequest(
      jsonRequest('/v1/sync/devices', { clinicId: 'clinic-1', deviceId: 'dev-2', name: 'Back office' }, admin),
      env,
    )
    const registration = (await registered.json()) as { token: string }
    assert.match(registration.token, /^vt_[0-9a-f]{64}$/)

    const devices = await handleRequest(
      new Request('https://clinic.test/v1/sync/devices?clinicId=clinic-1', { headers: admin }),
      env,
    )
    assert.deepEqual(
      ((await devices.json()) as { devices: Array<{ deviceId: string }> }).devices.map((device) => device.deviceId).toSorted(),
      ['dev-1', 'dev-2'],
    )

    const devicePush = await handleRequest(
      jsonRequest(
        '/v1/sync/push',
        pushBody({ deviceId: 'dev-2', baseVersion: 1, requestId: 'request-2' }),
        bearer(registration.token),
      ),
      env,
    )
    assert.deepEqual(await devicePush.json(), { version: 2, duplicate: false })

    const revoked = await handleRequest(
      jsonRequest('/v1/sync/devices/dev-2/revoke', { clinicId: 'clinic-1' }, admin),
      env,
    )
    assert.deepEqual(await revoked.json(), { revoked: true })

    const afterRevoke = await handleRequest(
      jsonRequest('/v1/sync/push', pushBody({ deviceId: 'dev-2', baseVersion: 2, requestId: 'request-3' }), bearer(registration.token)),
      env,
    )
    assert.equal(afterRevoke.status, 403)
    assert.equal(((await afterRevoke.json()) as { error: string }).error, 'device_revoked')
  })

  it('confines a device token to its own clinic and device', async () => {
    const env = createEnv({ token: 'admin-token' })
    const registered = await handleRequest(
      jsonRequest('/v1/sync/devices', { clinicId: 'clinic-1', deviceId: 'dev-2' }, bearer('admin-token')),
      env,
    )
    const { token } = (await registered.json()) as { token: string }

    const mismatch = await handleRequest(
      jsonRequest('/v1/sync/push', pushBody({ clinicId: 'clinic-2', document: clinicDocument('clinic-2') }), bearer(token)),
      env,
    )
    assert.equal(mismatch.status, 403)
    assert.equal(((await mismatch.json()) as { error: string }).error, 'device_mismatch')
  })

  it('refuses an invalid document and a duplicate retry is a no-op', async () => {
    const env = createEnv({ token: 'admin-token' })
    const admin = bearer('admin-token')

    const invalid = await handleRequest(
      jsonRequest('/v1/sync/push', pushBody({ document: { clinic: { id: 'clinic-1' } } }), admin),
      env,
    )
    assert.equal(invalid.status, 400)
    assert.equal(((await invalid.json()) as { error: string }).error, 'invalid_document')

    await handleRequest(jsonRequest('/v1/sync/push', pushBody(), admin), env)
    const retry = await handleRequest(jsonRequest('/v1/sync/push', pushBody(), admin), env)
    assert.deepEqual(await retry.json(), { version: 1, duplicate: true })

    const conflict = await handleRequest(
      jsonRequest('/v1/sync/push', pushBody({ baseVersion: 0, requestId: 'request-9' }), admin),
      env,
    )
    assert.equal(conflict.status, 409)
    assert.deepEqual(await conflict.json(), {
      error: 'version_conflict',
      message: 'The server is at version 1; pull before pushing again.',
      version: 1,
    })
  })

  it('answers an unknown API path with 404, never the SPA shell', async () => {
    const response = await handleRequest(new Request('https://clinic.test/v1/sync/nope'), createEnv())
    assert.equal(response.status, 404)
    assert.equal(((await response.json()) as { error: string }).error, 'not_found')
  })
})
