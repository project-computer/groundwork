/**
 * Sync contract types + the transport port the engine depends on.
 * Implementations (fetch, device tokens, localStorage bookkeeping) stay in
 * each platform app; this module is platform-free.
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

export interface DeviceRegistration {
  deviceId: string
  name: string
  token: string
}

export type RegisterResult =
  | { ok: true; registration: DeviceRegistration }
  | { ok: false; reason: 'network' | 'forbidden' | 'invalid'; message?: string }

/** The network boundary runSync depends on; platforms inject their client. */
export interface SyncTransport {
  push: (config: SyncConfig, meta: SyncMeta, requestId: string, document: unknown) => Promise<PushResult>
  pull: (config: SyncConfig, clinicId: string | null, since: number) => Promise<PullResult | PullFailure>
}
