/**
 * Entity-staged sync vocabulary (ADR-0049). The clinic document stays
 * local-first; saves become row-level outbox mutations and pulls advance a
 * server change-log cursor. These types are shared by the web store and the
 * reducer, not by the wire client.
 */

export interface SyncConfig {
  /** Base URL of the sync server, e.g. https://sync.example.com */
  url: string
  /** Device bearer token issued by enrolment. */
  token?: string
  /** Shown to administrators in the device list. */
  deviceName: string
  /** Optional clinic id kept for diagnostics / device management. */
  clinicId?: string
  /** Server-issued device id returned by enrolment (for the device list). */
  deviceId?: string
}

export interface SyncMeta {
  /** Stable id for this installation, generated once. */
  deviceId: string
  /** Last server change-log sequence this device pulled through. */
  serverVersion: number
  /** Local changes have not been acknowledged by the server yet. */
  dirty: boolean
}

export type SyncStatus = 'disabled' | 'pending' | 'syncing' | 'synced' | 'offline' | 'failed' | 'conflict' | 'revoked'

/** A mutation the server refused; kept for the Needs review state. */
export interface SyncRejectedMutation {
  mutationId: string
  entityType: string
  entityId: string
  code: string
  message: string
}

export type SyncOutcome =
  | { type: 'synced'; cursor: number; rejected: SyncRejectedMutation[] }
  | { type: 'network'; online: boolean }
  | { type: 'revoked' }
  | { type: 'invalid'; message: string }
