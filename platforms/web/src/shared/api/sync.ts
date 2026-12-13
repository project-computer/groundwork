/**
 * Sync transport. The only module beside `persistence`/`photos`
 * that talks to the network. It carries the whole clinic document — every
 * collection, pharmacy stock included — so the server holds one authoritative
 * copy and devices never merge quantities on their own.
 *
 * Sync bookkeeping (this device's id, the server version it last saw, the
 * pending request id) is device-local and deliberately kept OUT of the clinic
 * document: it describes this computer, not the clinic.
 */

export interface SyncConfig {
  /** Base URL of the sync server, e.g. https://sync.example.com */
  url: string
  token?: string
  /** Shown to administrators in the device list. */
  deviceName: string
  /**
   * Which clinic on the server to join. Optional: a server that holds one
   * clinic is discovered automatically. Required when it holds several,
   * because the server refuses to guess between them.
   */
  clinicId?: string
}

export interface SyncMeta {
  /** Stable id for this installation, generated once. */
  deviceId: string
  /** Last server version this device matched. */
  serverVersion: number
  /** A local change has not been acknowledged by the server yet. Survives a
   * restart so a crash between editing and syncing never strands the edit. */
  dirty: boolean
}

const emptySyncMeta = (): SyncMeta => ({ deviceId: crypto.randomUUID(), serverVersion: 0, dirty: false })

export type PushResult =
  | { ok: true; version: number; duplicate: boolean }
  | { ok: false; reason: 'conflict'; version: number }
  | { ok: false; reason: 'revoked' }
  | { ok: false; reason: 'invalid'; message: string }
  | { ok: false; reason: 'network' }

export interface PullResult {
  version: number
  /** Null when the device is already current. */
  document: unknown | null
  updatedAt: string | null
  /** The clinic the document belongs to; null when the server holds none. */
  clinicId: string | null
}

export interface SyncDevice {
  deviceId: string
  name: string
  registeredAt: string
  lastSeenAt: string
  revoked: boolean
}

interface NetworkFailure {
  ok: false
  reason: 'network'
}

export type PullFailure =
  | NetworkFailure
  | { ok: false; reason: 'revoked' }
  | { ok: false; reason: 'invalid'; message: string }

interface TransportResponse {
  ok: true
  status: number
  body: Record<string, unknown>
}

const CONFIG_KEY = 'vetcare:sync:config:v1'
const META_KEY = 'vetcare:sync:meta:v1'

/** Device-local sync bookkeeping keys; each system gets its own pair. */
export interface SyncStorageKeys {
  config: string
  meta: string
}

export const defaultSyncKeys: SyncStorageKeys = { config: CONFIG_KEY, meta: META_KEY }

export const pharmacySyncKeys: SyncStorageKeys = { config: 'vetcare:pharmacy:sync:config:v1', meta: 'vetcare:pharmacy:sync:meta:v1' }

export const loadSyncConfig = (keys: SyncStorageKeys = defaultSyncKeys): SyncConfig | null => {
  try {
    const raw = window.localStorage.getItem(keys.config)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<SyncConfig> | null
    return parsed && typeof parsed.url === 'string' && parsed.url.trim()
      ? { url: parsed.url.trim(), token: parsed.token, deviceName: parsed.deviceName ?? 'This device', clinicId: typeof parsed.clinicId === 'string' && parsed.clinicId.trim() ? parsed.clinicId.trim() : undefined }
      : null
  } catch {
    return null
  }
}

export const saveSyncConfig = (config: SyncConfig | null, keys: SyncStorageKeys = defaultSyncKeys): void => {
  if (config) window.localStorage.setItem(keys.config, JSON.stringify(config))
  else window.localStorage.removeItem(keys.config)
}

/** Loads this device's sync bookkeeping, creating it on first use. */
export const loadSyncMeta = (keys: SyncStorageKeys = defaultSyncKeys): SyncMeta => {
  try {
    const raw = window.localStorage.getItem(keys.meta)
    if (!raw) return emptySyncMeta()
    const parsed = JSON.parse(raw) as Partial<SyncMeta> | null
    if (!parsed || typeof parsed.deviceId !== 'string' || !parsed.deviceId) return emptySyncMeta()
    return {
      deviceId: parsed.deviceId,
      serverVersion: typeof parsed.serverVersion === 'number' && parsed.serverVersion >= 0 ? parsed.serverVersion : 0,
      dirty: parsed.dirty === true,
    }
  } catch {
    return emptySyncMeta()
  }
}

export const saveSyncMeta = (meta: SyncMeta, keys: SyncStorageKeys = defaultSyncKeys): void => {
  window.localStorage.setItem(keys.meta, JSON.stringify(meta))
}

const baseUrl = (config: SyncConfig) => config.url.replace(/\/+$/, '')

const REQUEST_TIMEOUT_MS = 30_000

const headers = (config: SyncConfig): Record<string, string> => {
  const result: Record<string, string> = { 'Content-Type': 'application/json' }
  if (config.token) result.Authorization = `Bearer ${config.token}`
  return result
}

/** One request; a network failure is folded into the result instead of thrown. */
const request = async (config: SyncConfig, path: string, init: RequestInit): Promise<TransportResponse | NetworkFailure> => {
  try {
    // A hung server must never leave the device stuck in "syncing".
    const response = await fetch(`${baseUrl(config)}/v1/sync${path}`, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
    const body = (await response.json().catch(() => ({}))) as Record<string, unknown>
    return { ok: true, status: response.status, body }
  } catch {
    return { ok: false, reason: 'network' }
  }
}

export const pushDocument = async (config: SyncConfig, meta: SyncMeta, requestId: string, document: unknown): Promise<PushResult> => {
  const response = await request(config, '/push', {
    method: 'POST',
    headers: headers(config),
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
    // Only an explicit device_revoked refusal is a revocation; any other
    // 403 (mismatch, forbidden) is a correctable configuration error.
    if (response.body.error === 'device_revoked') return { ok: false, reason: 'revoked' }
    return { ok: false, reason: 'invalid', message: String(response.body.message ?? 'The server refused this device (403).') }
  }
  if (response.status === 401) {
    return { ok: false, reason: 'invalid', message: 'The sync server refused the device token (401). Check the token in Settings and sync again.' }
  }
  // The document outgrew what the server accepts (its request-body limit).
  // Name the remedy: without it the clinic is stuck in "failed", and shared
  // stock and money actions refuse until sync works again.
  if (response.status === 413) {
    return { ok: false, reason: 'invalid', message: 'The clinic document is larger than the sync server accepts. Raise the server\u2019s SYNC_MAX_BODY_BYTES limit and sync again.' }
  }
  return { ok: false, reason: 'invalid', message: String(response.body.message ?? `The server refused the document (${response.status}).`) }
}

/**
 * Pulls the clinic's document if it is newer than `since`. A device that does
 * not know which clinic the server holds passes `null` and is answered with
 * the server's single clinic — or an empty result, or a refusal when the
 * server holds several and will not guess.
 */
export const pullDocument = async (config: SyncConfig, clinicId: string | null, since: number): Promise<PullResult | PullFailure> => {
  const query = clinicId === null ? `?since=${since}` : `?clinicId=${encodeURIComponent(clinicId)}&since=${since}`
  const response = await request(config, `/pull${query}`, { method: 'GET', headers: headers(config) })
  if (!response.ok) return response
  // 401 = unknown/rotated token, not a revocation (BUG-21): report it as a
  // correctable invalid-token failure so sync can retry after fixing the
  // token, instead of wedging in the terminal 'revoked' state.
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

/** Null when the list could not be fetched. */
export const listDevices = async (config: SyncConfig, clinicId: string): Promise<SyncDevice[] | null> => {
  const response = await request(config, `/devices?clinicId=${encodeURIComponent(clinicId)}`, { method: 'GET', headers: headers(config) })
  return !response.ok || response.status !== 200 ? null : ((response.body.devices as SyncDevice[]) ?? [])
}

export const revokeDevice = async (config: SyncConfig, clinicId: string, deviceId: string): Promise<boolean> => {
  const response = await request(config, `/devices/${encodeURIComponent(deviceId)}/revoke`, {
    method: 'POST',
    headers: headers(config),
    body: JSON.stringify({ clinicId }),
  })
  return response.ok && response.status === 200
}

interface DeviceRegistration {
  deviceId: string
  name: string
  token: string
}

export type RegisterResult =
  | { ok: true; registration: DeviceRegistration }
  | { ok: false; reason: 'network' | 'forbidden' | 'invalid'; message?: string }

/**
 * Provisions this device (or rotates its token) with the administrator token
 * currently in `config`. The returned token replaces the administrator one, so
 * the device keeps working after the shared secret is taken away.
 */
export const registerDevice = async (config: SyncConfig, clinicId: string, deviceId: string, name: string): Promise<RegisterResult> => {
  const response = await request(config, '/devices', {
    method: 'POST',
    headers: headers(config),
    body: JSON.stringify({ clinicId, deviceId, name }),
  })
  if (response.ok === false) return response
  if (response.status === 200) {
    return {
      ok: true,
      registration: {
        deviceId: String(response.body.deviceId),
        name: String(response.body.name),
        token: String(response.body.token),
      },
    }
  }
  return {
    ok: false,
    reason: response.status === 401 || response.status === 403 ? 'forbidden' : 'invalid',
    message: typeof response.body.message === 'string' ? response.body.message : undefined,
  }
}
