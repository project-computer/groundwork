/**
 * The sync HTTP contract, ported from `apps/sync-server/src/lib.rs`:
 *   POST /v1/sync/push
 *   GET  /v1/sync/pull?clinicId=&since=
 *   GET  /v1/sync/devices?clinicId=
 *   POST /v1/sync/devices
 *   POST /v1/sync/devices/:deviceId/revoke
 * The client (`apps/clinic/src/shared/api/sync.ts`) is the same for both
 * servers, so the responses must stay byte-compatible.
 */
import type { Env } from '../env.ts'
import { apiError, bearerToken, json, readJsonBody } from '../http.ts'
import { validateDocument } from './document.ts'
import {
  CLINIC_AMBIGUOUS,
  DEVICE_REVOKED,
  deviceByToken,
  hashToken,
  listDevices,
  pullAnyDocument,
  pullDocument,
  pushDocument,
  registerDevice,
  revokeDevice,
  type DeviceAuth,
} from './store.ts'

/** A whole clinic document arrives in one request; 32 MB is far beyond a
 * realistic clinic and still bounds the isolate's memory. */
export const MAX_PUSH_BYTES = 32 * 1024 * 1024

type Scope =
  | { kind: 'admin' }
  | { kind: 'device'; device: DeviceAuth }
  | { kind: 'unauthorized' }
  | { kind: 'revoked' }

const resolveScope = async (request: Request, env: Env): Promise<Scope> => {
  // No administrator token configured: open, local development only (the
  // Rust server has the same rule).
  if (!env.SYNC_TOKEN) return { kind: 'admin' }
  const token = bearerToken(request)
  if (!token) return { kind: 'unauthorized' }
  if (token === env.SYNC_TOKEN) return { kind: 'admin' }
  const device = await deviceByToken(env.DB, await hashToken(token))
  if (!device) return { kind: 'unauthorized' }
  return device.revoked ? { kind: 'revoked' } : { kind: 'device', device }
}

const deviceMismatch = (): Response =>
  apiError(403, 'device_mismatch', 'This device token belongs to another device or clinic.')

const unauthorized = (): Response =>
  apiError(401, 'unauthorized', 'A valid device token is required.')

const parseSince = (value: string | null): number => {
  const since = Number(value ?? 0)
  return Number.isSafeInteger(since) && since >= 0 ? since : 0
}

const handlePush = async (request: Request, env: Env, scope: Scope): Promise<Response> => {
  const parsed = await readJsonBody(request, MAX_PUSH_BYTES)
  if (!parsed.ok) return parsed.response
  const body = parsed.value

  const clinicId = typeof body.clinicId === 'string' ? body.clinicId.trim() : ''
  const deviceId = typeof body.deviceId === 'string' ? body.deviceId.trim() : ''
  const requestId = typeof body.requestId === 'string' ? body.requestId.trim() : ''
  const baseVersion = Number(body.baseVersion ?? 0)
  const deviceName =
    typeof body.deviceName === 'string' && body.deviceName.trim() ? body.deviceName.trim() : deviceId

  if (!clinicId) return apiError(400, 'clinic_required', 'clinicId is required.')
  if (!deviceId) return apiError(400, 'device_required', 'deviceId is required.')
  if (!requestId) return apiError(400, 'request_required', 'requestId is required.')
  if (!Number.isSafeInteger(baseVersion) || baseVersion < 0) {
    return apiError(400, 'invalid_request', 'baseVersion must be a non-negative integer.')
  }
  if (scope.kind === 'device' && (clinicId !== scope.device.clinicId || deviceId !== scope.device.deviceId)) {
    return deviceMismatch()
  }
  const invalid = validateDocument(body.document, clinicId)
  if (invalid) return apiError(400, 'invalid_document', invalid)

  const outcome = await pushDocument(env.DB, {
    clinicId,
    deviceId,
    deviceName,
    baseVersion,
    requestId,
    document: body.document,
  })
  if (outcome.kind === 'revoked') {
    return apiError(403, DEVICE_REVOKED, 'This device was revoked by an administrator.')
  }
  if (outcome.kind === 'conflict') {
    return apiError(409, 'version_conflict', `The server is at version ${outcome.version}; pull before pushing again.`, {
      version: outcome.version,
    })
  }
  return json({ version: outcome.version, duplicate: outcome.duplicate })
}

const handlePull = async (url: URL, env: Env, scope: Scope): Promise<Response> => {
  const requested = url.searchParams.get('clinicId')?.trim() || null
  const since = parseSince(url.searchParams.get('since'))
  const clinicId =
    scope.kind === 'device'
      ? requested && requested !== scope.device.clinicId
        ? null
        : scope.device.clinicId
      : requested
  if (scope.kind === 'device' && requested && requested !== scope.device.clinicId) {
    return deviceMismatch()
  }

  if (clinicId) {
    const result = await pullDocument(env.DB, clinicId, since)
    return json(result)
  }
  const any = await pullAnyDocument(env.DB, since)
  if (any.kind === 'ambiguous') {
    return apiError(409, CLINIC_AMBIGUOUS, 'The server holds several clinics; name one with clinicId.')
  }
  return json(any.result)
}

const handleDevices = async (url: URL, env: Env, scope: Scope): Promise<Response> => {
  const requested = url.searchParams.get('clinicId')?.trim() || ''
  if (scope.kind === 'device' && requested && requested !== scope.device.clinicId) {
    return deviceMismatch()
  }
  const clinicId = scope.kind === 'device' ? scope.device.clinicId : requested
  if (!clinicId) return apiError(400, 'clinic_required', 'clinicId is required.')
  return json({ devices: await listDevices(env.DB, clinicId) })
}

const handleRegisterDevice = async (request: Request, env: Env, scope: Scope): Promise<Response> => {
  if (scope.kind === 'device') {
    return apiError(403, 'admin_required', 'Only the administrator token can register devices.')
  }
  const parsed = await readJsonBody(request, 8 * 1024)
  if (!parsed.ok) return parsed.response
  const clinicId = typeof parsed.value.clinicId === 'string' ? parsed.value.clinicId.trim() : ''
  const deviceId = typeof parsed.value.deviceId === 'string' ? parsed.value.deviceId.trim() : ''
  const name =
    typeof parsed.value.name === 'string' && parsed.value.name.trim() ? parsed.value.name.trim() : deviceId
  if (!clinicId) return apiError(400, 'clinic_required', 'clinicId is required.')
  if (!deviceId) return apiError(400, 'device_required', 'deviceId is required.')

  const outcome = await registerDevice(env.DB, clinicId, deviceId, name)
  if (outcome.kind === 'revoked') {
    return apiError(403, DEVICE_REVOKED, 'This device was revoked by an administrator.')
  }
  return json(outcome.registration)
}

const handleRevokeDevice = async (
  request: Request,
  env: Env,
  scope: Scope,
  deviceId: string,
): Promise<Response> => {
  const parsed = await readJsonBody(request, 8 * 1024)
  if (!parsed.ok) return parsed.response
  const clinicId = typeof parsed.value.clinicId === 'string' ? parsed.value.clinicId.trim() : ''
  if (!clinicId) return apiError(400, 'clinic_required', 'clinicId is required.')
  if (scope.kind === 'device' && clinicId !== scope.device.clinicId) return deviceMismatch()
  if (!(await revokeDevice(env.DB, clinicId, deviceId))) {
    return apiError(404, 'device_not_found', 'No such device for this clinic.')
  }
  return json({ revoked: true })
}

const REVOKE_PATH = /^\/v1\/sync\/devices\/([^/]+)\/revoke$/

/** Handles every /v1/ request; anything else is the static app's. */
export const handleSyncRequest = async (request: Request, env: Env): Promise<Response> => {
  const url = new URL(request.url)
  const method = request.method.toUpperCase()
  const scope = await resolveScope(request, env)
  if (scope.kind === 'unauthorized') return unauthorized()
  if (scope.kind === 'revoked') {
    return apiError(403, DEVICE_REVOKED, 'This device was revoked by an administrator.')
  }

  if (url.pathname === '/v1/sync/push' && method === 'POST') return handlePush(request, env, scope)
  if (url.pathname === '/v1/sync/pull' && method === 'GET') return handlePull(url, env, scope)
  if (url.pathname === '/v1/sync/devices' && method === 'GET') return handleDevices(url, env, scope)
  if (url.pathname === '/v1/sync/devices' && method === 'POST') {
    return handleRegisterDevice(request, env, scope)
  }
  const revoke = REVOKE_PATH.exec(url.pathname)
  if (revoke && method === 'POST') {
    return handleRevokeDevice(request, env, scope, decodeURIComponent(revoke[1]!))
  }
  return apiError(404, 'not_found', 'API endpoint not found.')
}
