import type { PullFailure, PullResult, PushResult, SyncConfig, SyncMeta } from './types'

/**
 * One sync step against the server. A document is the unit of sync, so every
 * collection travels together and two devices can never merge stock
 * quantities on their own: a push only succeeds against the exact server
 * version the device last saw, and anything else becomes an explicit conflict
 * for the user to resolve.
 *
 * The cycle is generic over the document through a `SyncAdapter`: the clinic
 * and the pharmacy each describe their own document and read their own copy,
 * but share this one protocol. Nothing here touches React state.
 */

export type SyncStatus = 'disabled' | 'pending' | 'syncing' | 'synced' | 'offline' | 'failed' | 'conflict' | 'revoked'

/** The user's explicit answer to a conflict. Neither choice is automatic. */
export interface SyncResolution {
  choice: 'server' | 'local'
  /** The server version that conflicted. */
  version: number
}

export type SyncOutcome<T> =
  | { type: 'pushed'; version: number }
  | { type: 'pulled'; version: number; document: T }
  | { type: 'up-to-date'; version: number }
  | { type: 'conflict'; version: number; document: T | null }
  | { type: 'revoked' }
  | { type: 'network'; online: boolean }
  | { type: 'invalid'; message: string }

export interface SyncResult<T> {
  outcome: SyncOutcome<T>
  meta: SyncMeta
}

/** What the server needs to know about one document, and what it carries. */
interface SyncDocumentDescription {
  /** The tenant key the document is stored under. */
  id: string
  /** Human name used when another clinic already occupies the server. */
  name: string
  /** The JSON the server stores. */
  payload: unknown
  /** No records yet: a device that has not started working. */
  empty: boolean
}

export interface SyncAdapter<T> {
  describe: (document: T) => SyncDocumentDescription
  /** Validates a server payload; null when it is not this kind of document. */
  read: (payload: unknown) => T | null
}

export interface SyncInput<T> {
  config: SyncConfig
  meta: SyncMeta
  document: T
  /** True when a local change has not been acknowledged by the server yet. */
  dirty: boolean
  online: boolean
  resolution?: SyncResolution
  adapter: SyncAdapter<T>
}

/**
 * The request id is derived from the content itself. Retrying the same
 * document — after a lost response, or after a crash and restart — sends the
 * same id, so the server treats it as the same request; a document that
 * changed in the meantime gets a different id and can never be swallowed as a
 * retry of an older one. Two FNV-1a lanes over the serialised document: a
 * stable fingerprint for idempotency, not a security hash.
 */
export const documentFingerprint = (document: unknown): string => {
  const text = JSON.stringify(document)
  let high = 0x811c9dc5
  let low = 0x01000193
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index)
    high = Math.imul(high ^ code, 0x01000193)
    low = Math.imul(low ^ ((code + index) & 0xff), 0x01000193)
  }
  return `${(high >>> 0).toString(16).padStart(8, '0')}${(low >>> 0).toString(16).padStart(8, '0')}`
}

/** The HTTP seam: one push/pull pair per platform (web fetch, Expo fetch).
 * The engine below is generic over this transport (ADR-0044 ports). */
export interface SyncTransport {
  pullDocument: (config: SyncConfig, clinicId: string | null, since: number) => Promise<PullResult | PullFailure>
  pushDocument: (config: SyncConfig, meta: SyncMeta, requestId: string, document: unknown) => Promise<PushResult>
}

/**
 * Binds the generic engine to one platform transport. The desktop app
 * passes its fetch transport (app/store/sync shim); mobile passes an Expo
 * transport with SecureStore token storage (Phase 2). Behavior is the
 * pre-extraction runSync, unchanged.
 */
export const createRunSync = (transport: SyncTransport) => {
  interface ReadPull<T> {
    version: number
    document: T | null
    clinicId: string | null
    /** Null when the answer was read; otherwise the outcome the refusal maps to. */
    failure: SyncOutcome<T> | null
  }

  /** A `clinicId` of null asks which clinic the server holds instead of naming one. */
  const readPull = async <T>(config: SyncConfig, clinicId: string | null, since: number, online: boolean, adapter: SyncAdapter<T>): Promise<ReadPull<T>> => {
    const pulled = await transport.pullDocument(config, clinicId, since)
    if ('ok' in pulled) {
      const failure: SyncOutcome<T> =
        pulled.reason === 'revoked'
          ? { type: 'revoked' }
          : pulled.reason === 'invalid'
            ? { type: 'invalid', message: pulled.message }
            : { type: 'network', online }
      return { version: 0, document: null, clinicId: null, failure }
    }
    if (pulled.document === null) return { version: pulled.version, document: null, clinicId: pulled.clinicId, failure: null }
    const document = adapter.read(pulled.document)
    if (!document) {
      return {
        version: pulled.version,
        document: null,
        clinicId: pulled.clinicId,
        failure: { type: 'invalid', message: 'The server sent a document this device could not read.' },
      }
    }
    return { version: pulled.version, document, clinicId: pulled.clinicId, failure: null }
  }

  /** Brings the device up to the server's current copy. */
  const pullLatest = async <T>(config: SyncConfig, meta: SyncMeta, clinicId: string, online: boolean, whole: boolean, adapter: SyncAdapter<T>): Promise<SyncResult<T>> => {
    const pulled = await readPull(config, clinicId, whole ? 0 : meta.serverVersion, online, adapter)
    if (pulled.failure) return { outcome: pulled.failure, meta }
    if (pulled.document === null) return { outcome: { type: 'up-to-date', version: pulled.version }, meta: { ...meta, serverVersion: pulled.version } }
    return {
      outcome: { type: 'pulled', version: pulled.version, document: pulled.document },
      meta: { ...meta, serverVersion: pulled.version, dirty: false },
    }
  }

  type PushRefusal = Exclude<Awaited<ReturnType<SyncTransport['pushDocument']>>, { ok: true }>

  /** The server did not take the push: find out which refusal it was. */
  const pushRefused = async <T>(config: SyncConfig, meta: SyncMeta, clinicId: string, online: boolean, refusal: PushRefusal, adapter: SyncAdapter<T>): Promise<SyncResult<T>> => {
    if (refusal.reason === 'network') return { outcome: { type: 'network', online }, meta }
    if (refusal.reason === 'revoked') return { outcome: { type: 'revoked' }, meta }
    if (refusal.reason === 'invalid') return { outcome: { type: 'invalid', message: refusal.message }, meta }
    // Another device moved the document on. Fetch that copy so the user can see
    // what differs before choosing; the local edits stay untouched meanwhile.
    const pulled = await readPull(config, clinicId, 0, online, adapter)
    if (pulled.failure) return { outcome: pulled.failure, meta }
    return { outcome: { type: 'conflict', version: pulled.version, document: pulled.document }, meta }
  }

  const runSync = async <T>({ config, meta, document, dirty, online, resolution, adapter }: SyncInput<T>): Promise<SyncResult<T>> => {
    const described = adapter.describe(document)
    const clinicId = described.id
    const targetClinicId = config.clinicId ?? clinicId

    // An explicit clinic on the server that is not this document's yet: read it
    // first and let the user adopt it. Local records are never pushed under
    // another clinic's id.
    if (targetClinicId !== clinicId) return pullLatest(config, { ...meta, dirty: false }, targetClinicId, online, true, adapter)

    // A landed push counts even if the confirming pull that follows it fails:
    // the next sync pulls anyway, and a repeat of the same content is a no-op.
    const push = async (base: SyncMeta): Promise<SyncResult<T>> => {
      const result = await transport.pushDocument(config, base, documentFingerprint(described.payload), described.payload)
      // Until the server takes it, the change stays unacknowledged.
      if (!result.ok) return pushRefused(config, { ...meta, dirty: true }, clinicId, online, result, adapter)
      const pushed: SyncMeta = { ...meta, serverVersion: result.version, dirty: false }
      const confirmed = await pullLatest(config, pushed, clinicId, online, false, adapter)
      if (confirmed.outcome.type === 'up-to-date' || confirmed.outcome.type === 'network') {
        return { outcome: { type: 'pushed', version: result.version }, meta: pushed }
      }
      return confirmed
    }

    // "Keep this device's version": push on top of the conflicting version so it
    // deliberately replaces the server copy.
    if (resolution?.choice === 'local') return push({ ...meta, serverVersion: resolution.version })

    // "Use the other device's version": take the server copy whole, whatever is
    // still pending locally — the user chose to drop it.
    if (resolution?.choice === 'server') return pullLatest(config, { ...meta, dirty: false }, clinicId, online, true, adapter)

    // A device that has never matched this server first asks which clinic it
    // holds. Each device creates its own clinic when the app is first set up,
    // so without this a second computer would upload a separate clinic beside
    // the first instead of joining it. An explicit clinic id skips the question.
    if (meta.serverVersion === 0 && !config.clinicId) {
      const found = await readPull(config, null, 0, online, adapter)
      if (found.failure) return { outcome: found.failure, meta }
      if (found.document) {
        // A device that has not recorded anything yet joins the clinic as it is.
        if (described.empty) {
          return {
            outcome: { type: 'pulled', version: found.version, document: found.document },
            meta: { ...meta, serverVersion: found.version, dirty: false },
          }
        }
        // One server, one clinic: a second clinic's records are never uploaded
        // beside the first. The same clinic id (a reinstalled device) carries on
        // to the push, where the server's version decides what happens.
        if (found.clinicId !== clinicId) {
          const serverName = adapter.describe(found.document).name
          return {
            outcome: {
              type: 'invalid',
              message: `The server already holds the clinic "${serverName}", and this device's records belong to a different clinic, so they were not uploaded. Back up this device's records before joining that clinic.`,
            },
            meta,
          }
        }
      }
    }

    if (!dirty) return pullLatest(config, meta, clinicId, online, false, adapter)
    return push(meta)
  }

  return runSync
}
