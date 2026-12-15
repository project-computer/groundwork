/**
 * Platform ports (ADR-0044): every capability that differs per platform
 * enters the shared core through one of these interfaces. Web/desktop
 * implement them over IndexedDB/Tauri/localStorage (apps/desktop/src/shared/api);
 * mobile implements them over Expo SQLite/FileSystem/SecureStore (Phase 2).
 * The core itself imports no React, DOM, Tauri, Expo, or Node APIs.
 */

/** Wall clock. Reducers read time only through this port. */
export interface ClockPort {
  now(): Date
}

/** Id generation (UUID). Web: crypto.randomUUID; mobile: expo-crypto. */
export interface IdPort {
  newId(): string
}

/** The ports the pure reducers depend on. Providers inject their platform's
 * ports; the default below preserves the pre-extraction web behavior
 * (Date + crypto.randomUUID) for callers that pass nothing. */
export interface ReducerPorts {
  clock: ClockPort
  id: IdPort
}

export const defaultReducerPorts: ReducerPorts = {
  clock: { now: () => new Date() },
  id: { newId: () => crypto.randomUUID() },
}

/** Whole-document persistence: one load/save of the document per tenant. */
export interface PersistencePort<T> {
  load(): Promise<T | null>
  save(document: T): Promise<void>
}

/** Attachment bytes beside the document (metadata stays in-document). */
export interface PhotoStorePort {
  putPhoto(bytes: Uint8Array, mime: string): Promise<{ storageKey: string; contentHash: string; size: number }>
  loadPhoto(storageKey: string): Promise<Uint8Array | null>
  deletePhoto(storageKey: string): Promise<void>
}

/** Device-token storage. Never the document store, never plaintext files. */
export interface TokenStorePort {
  getToken(key: string): Promise<string | null>
  setToken(key: string, value: string): Promise<void>
  deleteToken(key: string): Promise<void>
}

/** Content fingerprints: the sync engine's FNV request id (pure, in core)
 * and SHA-256 hex for attachment/backup integrity (platform crypto). */
export interface FingerprintPort {
  fingerprint(document: unknown): string
  sha256Hex(bytes: Uint8Array): Promise<string>
}

/** Local notifications only in v1 (ADR-0044); remote push is Phase 6+. */
export interface NotifierPort {
  scheduleLocal(id: string, title: string, body: string, at: Date): Promise<void>
  cancelLocal(id: string): Promise<void>
}

/** Reachability as the sync engine sees it (best-effort, never correctness). */
export interface ReachabilityPort {
  isOnline(): boolean
}
