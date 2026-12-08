import { parseClinicState } from '@/shared/api/persistence'
import { pullDocument, pushDocument, type SyncConfig, type SyncMeta } from '@/shared/api/sync'
import { CLINIC_STATE_COLLECTIONS, type ClinicState } from '@/shared/domain/types'

/**
 * One sync step against the server. The whole clinic document is
 * the unit of sync, so every collection travels together and two devices can
 * never merge stock quantities on their own: a push only succeeds against the
 * exact server version the device last saw, and anything else becomes an
 * explicit conflict for the user to resolve.
 *
 * This module decides what to do; the provider persists the returned meta and
 * the reducer applies the outcome. Nothing here touches React state.
 */

export type SyncStatus = 'disabled' | 'pending' | 'syncing' | 'synced' | 'offline' | 'failed' | 'conflict' | 'revoked'

/** The user's explicit answer to a conflict. Neither choice is automatic. */
export interface SyncResolution {
  choice: 'server' | 'local'
  /** The server version that conflicted. */
  version: number
}

export type SyncOutcome =
  | { type: 'pushed'; version: number }
  | { type: 'pulled'; version: number; document: ClinicState }
  | { type: 'up-to-date'; version: number }
  | { type: 'conflict'; version: number; document: ClinicState | null }
  | { type: 'revoked' }
  | { type: 'network'; online: boolean }
  | { type: 'invalid'; message: string }

export interface SyncResult {
  outcome: SyncOutcome
  meta: SyncMeta
}

export interface SyncInput {
  config: SyncConfig
  meta: SyncMeta
  document: ClinicState
  /** True when a local change has not been acknowledged by the server yet. */
  dirty: boolean
  online: boolean
  resolution?: SyncResolution
}

/**
 * The request id is derived from the content itself. Retrying the same
 * document — after a lost response, or after a crash and restart — sends the
 * same id, so the server treats it as the same request; a document that
 * changed in the meantime gets a different id and can never be swallowed as a
 * retry of an older one. Two FNV-1a lanes over the serialised document: a
 * stable fingerprint for idempotency, not a security hash.
 */
export const documentFingerprint = (document: ClinicState): string => {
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

/** True when no collection holds a record: a device that has not started working yet. */
const isEmptyDocument = (document: ClinicState): boolean => CLINIC_STATE_COLLECTIONS.every((key) => document[key].length === 0)

interface ReadPull {
  version: number
  document: ClinicState | null
  clinicId: string | null
  /** Null when the answer was read; otherwise the outcome the refusal maps to. */
  failure: SyncOutcome | null
}

/** A `clinicId` of null asks which clinic the server holds instead of naming one. */
const readPull = async (config: SyncConfig, clinicId: string | null, since: number, online: boolean): Promise<ReadPull> => {
  const pulled = await pullDocument(config, clinicId, since)
  if ('ok' in pulled) {
    const failure: SyncOutcome =
      pulled.reason === 'revoked'
        ? { type: 'revoked' }
        : pulled.reason === 'invalid'
          ? { type: 'invalid', message: pulled.message }
          : { type: 'network', online }
    return { version: 0, document: null, clinicId: null, failure }
  }
  if (pulled.document === null) return { version: pulled.version, document: null, clinicId: pulled.clinicId, failure: null }
  const document = parseClinicState(pulled.document)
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
const pullLatest = async (config: SyncConfig, meta: SyncMeta, clinicId: string, online: boolean, whole: boolean): Promise<SyncResult> => {
  const pulled = await readPull(config, clinicId, whole ? 0 : meta.serverVersion, online)
  if (pulled.failure) return { outcome: pulled.failure, meta }
  if (pulled.document === null) return { outcome: { type: 'up-to-date', version: pulled.version }, meta: { ...meta, serverVersion: pulled.version } }
  return {
    outcome: { type: 'pulled', version: pulled.version, document: pulled.document },
    meta: { ...meta, serverVersion: pulled.version, dirty: false },
  }
}

type PushRefusal = Exclude<Awaited<ReturnType<typeof pushDocument>>, { ok: true }>

/** The server did not take the push: find out which refusal it was. */
const pushRefused = async (config: SyncConfig, meta: SyncMeta, clinicId: string, online: boolean, refusal: PushRefusal): Promise<SyncResult> => {
  if (refusal.reason === 'network') return { outcome: { type: 'network', online }, meta }
  if (refusal.reason === 'revoked') return { outcome: { type: 'revoked' }, meta }
  if (refusal.reason === 'invalid') return { outcome: { type: 'invalid', message: refusal.message }, meta }
  // Another device moved the document on. Fetch that copy so the user can see
  // what differs before choosing; the local edits stay untouched meanwhile.
  const pulled = await readPull(config, clinicId, 0, online)
  if (pulled.failure) return { outcome: pulled.failure, meta }
  return { outcome: { type: 'conflict', version: pulled.version, document: pulled.document }, meta }
}

export const runSync = async ({ config, meta, document, dirty, online, resolution }: SyncInput): Promise<SyncResult> => {
  const clinicId = document.clinic.id
  const targetClinicId = config.clinicId ?? clinicId

  // An explicit clinic on the server that is not this document's yet: read it
  // first and let the user adopt it. Local records are never pushed under
  // another clinic's id.
  if (targetClinicId !== clinicId) return pullLatest(config, { ...meta, dirty: false }, targetClinicId, online, true)

  // A landed push counts even if the confirming pull that follows it fails:
  // the next sync pulls anyway, and a repeat of the same content is a no-op.
  const push = async (base: SyncMeta): Promise<SyncResult> => {
    const result = await pushDocument(config, base, documentFingerprint(document), document)
    // Until the server takes it, the change stays unacknowledged.
    if (!result.ok) return pushRefused(config, { ...meta, dirty: true }, clinicId, online, result)
    const pushed: SyncMeta = { ...meta, serverVersion: result.version, dirty: false }
    const confirmed = await pullLatest(config, pushed, clinicId, online, false)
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
  if (resolution?.choice === 'server') return pullLatest(config, { ...meta, dirty: false }, clinicId, online, true)

  // A device that has never matched this server first asks which clinic it
  // holds. Each device creates its own clinic when the app is first set up,
  // so without this a second computer would upload a separate clinic beside
  // the first instead of joining it. An explicit clinic id skips the question.
  if (meta.serverVersion === 0 && !config.clinicId) {
    const found = await readPull(config, null, 0, online)
    if (found.failure) return { outcome: found.failure, meta }
    if (found.document) {
      // A device that has not recorded anything yet joins the clinic as it is.
      if (isEmptyDocument(document)) {
        return {
          outcome: { type: 'pulled', version: found.version, document: found.document },
          meta: { ...meta, serverVersion: found.version, dirty: false },
        }
      }
      // One server, one clinic: a second clinic's records are never uploaded
      // beside the first. The same clinic id (a reinstalled device) carries on
      // to the push, where the server's version decides what happens.
      if (found.clinicId !== clinicId) {
        return {
          outcome: {
            type: 'invalid',
            message: `The server already holds the clinic "${found.document.clinic.name}", and this device's records belong to a different clinic, so they were not uploaded. Back up this device's records before joining that clinic.`,
          },
          meta,
        }
      }
    }
  }

  if (!dirty) return pullLatest(config, meta, clinicId, online, false)
  return push(meta)
}
