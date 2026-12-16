import type { PullFailure, PullResult, PushResult, SyncConfig, SyncDevice, SyncMeta, SyncTransport } from '@groundwork/clinic-core'

/**
 * Fetch sync transport for mobile (Phase 2): the same protocol v1 contract
 * as the desktop transport (shared/api/sync) — push against the seen
 * version, pull since, device registration trades the admin token for a
 * device token — but configuration resolves through an injected loader
 * (SecureStore-backed, see secure-store.ts) instead of localStorage, and
 * timeouts use AbortController (portable to Hermes) not AbortSignal.timeout.
 */

export interface MobileSyncConfig {
  url: string
  deviceName: string
  clinicId?: string
}

interface TransportResponse {
  ok: true
  status: number
  body: Record<string, unknown>
}

interface NetworkFailure {
  ok: false
  reason: 'network'
}

const REQUEST_TIMEOUT_MS = 30_000

const baseUrl = (url: string): string => url.replace(/\/+$/, '')

const headersFor = (token: string): Record<string, string> => ({
  'Content-Type': 'application/json',
  Authorization: `Bearer ${token}`,
})

/** One request; a network failure is folded into the result, never thrown. */
const request = async (url: string, token: string, path: string, init: RequestInit): Promise<TransportResponse | NetworkFailure> => {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  try {
    const response = await fetch(`${baseUrl(url)}/v1/sync${path}`, { ...init, signal: controller.signal })
    const body = (await response.json().catch(() => ({}))) as Record<string, unknown>
    return { ok: true, status: response.status, body }
  } catch {
    return { ok: false, reason: 'network' }
  } finally {
    clearTimeout(timer)
  }
}

const asSyncConfig = (loaded: MobileSyncConfig & { token: string }): SyncConfig => ({
  url: loaded.url,
  token: loaded.token,
  deviceName: loaded.deviceName,
  clinicId: loaded.clinicId,
})

export { asSyncConfig }

export interface RegisterResult {
  ok: true
  token: string
  deviceId: string
}

/** Provisions this device with the administrator token (enrollment, once).
 * The returned device token replaces the admin token in stored config. */
export const registerDeviceWithAdminToken = async (
  admin: MobileSyncConfig & { token: string },
  clinicId: string,
  deviceId: string,
  deviceName: string,
): Promise<RegisterResult | { ok: false; message: string }> => {
  const response = await request(admin.url, admin.token, '/devices', {
    method: 'POST',
    headers: headersFor(admin.token),
    body: JSON.stringify({ clinicId, deviceId, name: deviceName }),
  })
  if (response.ok === false) return { ok: false, message: 'Could not reach the sync server. Check the server address and try again.' }
  if (response.status === 200) {
    return { ok: true, token: String(response.body.token), deviceId: String(response.body.deviceId) }
  }
  if (response.body.error === 'device_revoked') {
    return { ok: false, message: String(response.body.message ?? 'This device was revoked by an administrator.') }
  }
  const message =
    response.status === 401 || response.status === 403
      ? 'The administrator token was refused. Check it and try again.'
      : String(response.body.message ?? `The server refused enrollment (${response.status}).`)
  return { ok: false, message }
}

const pushDocument = async (config: SyncConfig, meta: SyncMeta, requestId: string, document: unknown): Promise<PushResult> => {
  const response = await request(config.url, config.token ?? '', '/push', {
    method: 'POST',
    headers: headersFor(config.token ?? ''),
    body: JSON.stringify({
      clinicId: (document as { clinic: { id: string } }).clinic.id,
      deviceId: meta.deviceId,
      deviceName: config.deviceName,
      baseVersion: meta.serverVersion,
      requestId,
      document,
    }),
  })
  if (response.ok === false) return response
  if (response.status === 200) return { ok: true, version: Number(response.body.version), duplicate: response.body.duplicate === true }
  if (response.status === 409) return { ok: false, reason: 'conflict', version: Number(response.body.version) }
  if (response.status === 403) {
    if (response.body.error === 'device_revoked') return { ok: false, reason: 'revoked' }
    return { ok: false, reason: 'invalid', message: String(response.body.message ?? 'The server refused this device (403).') }
  }
  if (response.status === 401) {
    return { ok: false, reason: 'invalid', message: 'The sync server refused the device token (401). Check the token in Settings and sync again.' }
  }
  if (response.status === 413) {
    return { ok: false, reason: 'invalid', message: 'The clinic document is larger than the sync server accepts. Raise the server’s SYNC_MAX_BODY_BYTES limit and sync again.' }
  }
  return { ok: false, reason: 'invalid', message: String(response.body.message ?? `The server refused the document (${response.status}).`) }
}

const pullDocument = async (config: SyncConfig, clinicId: string | null, since: number): Promise<PullResult | PullFailure> => {
  const query = clinicId === null ? `?since=${since}` : `?clinicId=${encodeURIComponent(clinicId)}&since=${since}`
  const response = await request(config.url, config.token ?? '', `/pull${query}`, {
    method: 'GET',
    headers: headersFor(config.token ?? ''),
  })
  if (!response.ok) return response
  if (response.status === 401) {
    return { ok: false, reason: 'invalid', message: 'The sync server refused the device token (401). Check the token in Settings and sync again.' }
  }
  if (response.status === 403) {
    if (response.body.error === 'device_revoked') return { ok: false, reason: 'revoked' }
    return { ok: false, reason: 'invalid', message: String(response.body.message ?? 'The server refused this device (403).') }
  }
  if (response.status !== 200) {
    return { ok: false, reason: 'invalid', message: String(response.body.message ?? `The server answered ${response.status}.`) }
  }
  return {
    version: Number(response.body.version),
    document: response.body.document ?? null,
    updatedAt: (response.body.updatedAt as string | null) ?? null,
    clinicId: (response.body.clinicId as string | null) ?? null,
  }
}

/** The SyncTransport the mobile store binds into createRunSync. The store
 * loads MobileSyncConfig + token from the TokenStore and passes the built
 * SyncConfig in, exactly like the desktop provider does. */
export const mobileTransport: SyncTransport = { pullDocument, pushDocument }

export const listDevices = async (config: MobileSyncConfig & { token: string }, clinicId: string): Promise<SyncDevice[] | null> => {
  const response = await request(config.url, config.token, `/devices?clinicId=${encodeURIComponent(clinicId)}`, {
    method: 'GET',
    headers: headersFor(config.token),
  })
  return !response.ok || response.status !== 200 ? null : ((response.body.devices as SyncDevice[]) ?? [])
}
