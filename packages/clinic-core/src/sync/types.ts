export interface SyncConfig {
  url: string
  token?: string
  deviceName: string
  clinicId?: string
}

export interface SyncMeta {
  deviceId: string
  serverVersion: number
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
  document: unknown | null
  updatedAt: string | null
  clinicId: string | null
}

export interface SyncDevice {
  deviceId: string
  name: string
  registeredAt: string
  lastSeenAt: string
  revoked: boolean
}

export interface NetworkFailure {
  ok: false
  reason: 'network'
}

export type PullFailure =
  | NetworkFailure
  | { ok: false; reason: 'revoked' }
  | { ok: false; reason: 'invalid'; message: string }
