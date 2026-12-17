import type { PullFailure, PullResult, PushResult, SyncConfig, SyncMeta } from './types'

export type SyncStatus = 'disabled' | 'pending' | 'syncing' | 'synced' | 'offline' | 'failed' | 'conflict' | 'revoked'

export interface SyncResolution {
  choice: 'server' | 'local'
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

interface SyncDocumentDescription {
  id: string
  name: string
  payload: unknown
  empty: boolean
}

export interface SyncAdapter<T> {
  describe: (document: T) => SyncDocumentDescription
  read: (payload: unknown) => T | null
}

export interface SyncInput<T> {
  config: SyncConfig
  meta: SyncMeta
  document: T
  dirty: boolean
  online: boolean
  resolution?: SyncResolution
  adapter: SyncAdapter<T>
}

const FNV_OFFSET_BASIS = 0x811c9dc5
const FNV_PRIME = 0x01000193

export const documentFingerprint = (document: unknown): string => {
  const text = JSON.stringify(document)
  let high = FNV_OFFSET_BASIS
  let low = FNV_PRIME
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index)
    high = Math.imul(high ^ code, FNV_PRIME)
    low = Math.imul(low ^ ((code + index) & 0xff), FNV_PRIME)
  }
  return `${(high >>> 0).toString(16).padStart(8, '0')}${(low >>> 0).toString(16).padStart(8, '0')}`
}

export interface SyncTransport {
  pullDocument: (config: SyncConfig, clinicId: string | null, since: number) => Promise<PullResult | PullFailure>
  pushDocument: (config: SyncConfig, meta: SyncMeta, requestId: string, document: unknown) => Promise<PushResult>
}

export const createRunSync = (transport: SyncTransport) => {
  interface ReadPull<T> {
    version: number
    document: T | null
    clinicId: string | null
    failure: SyncOutcome<T> | null
  }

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

  const pullLatest = async <T>(config: SyncConfig, meta: SyncMeta, clinicId: string, online: boolean, fullPull: boolean, adapter: SyncAdapter<T>): Promise<SyncResult<T>> => {
    const pulled = await readPull(config, clinicId, fullPull ? 0 : meta.serverVersion, online, adapter)
    if (pulled.failure) return { outcome: pulled.failure, meta }
    if (pulled.document === null) return { outcome: { type: 'up-to-date', version: pulled.version }, meta: { ...meta, serverVersion: pulled.version } }
    return {
      outcome: { type: 'pulled', version: pulled.version, document: pulled.document },
      meta: { ...meta, serverVersion: pulled.version, dirty: false },
    }
  }

  type PushRefusal = Exclude<Awaited<ReturnType<SyncTransport['pushDocument']>>, { ok: true }>

  const pushRefused = async <T>(config: SyncConfig, meta: SyncMeta, clinicId: string, online: boolean, refusal: PushRefusal, adapter: SyncAdapter<T>): Promise<SyncResult<T>> => {
    if (refusal.reason === 'network') return { outcome: { type: 'network', online }, meta }
    if (refusal.reason === 'revoked') return { outcome: { type: 'revoked' }, meta }
    if (refusal.reason === 'invalid') return { outcome: { type: 'invalid', message: refusal.message }, meta }
    const pulled = await readPull(config, clinicId, 0, online, adapter)
    if (pulled.failure) return { outcome: pulled.failure, meta }
    return { outcome: { type: 'conflict', version: pulled.version, document: pulled.document }, meta }
  }

  const runSync = async <T>({ config, meta, document, dirty, online, resolution, adapter }: SyncInput<T>): Promise<SyncResult<T>> => {
    const described = adapter.describe(document)
    const clinicId = described.id
    const targetClinicId = config.clinicId ?? clinicId
    const joiningAnotherClinic = targetClinicId !== clinicId

    if (joiningAnotherClinic) return pullLatest(config, { ...meta, dirty: false }, targetClinicId, online, true, adapter)

    const push = async (base: SyncMeta): Promise<SyncResult<T>> => {
      const result = await transport.pushDocument(config, base, documentFingerprint(described.payload), described.payload)
      if (!result.ok) return pushRefused(config, { ...meta, dirty: true }, clinicId, online, result, adapter)
      const pushed: SyncMeta = { ...meta, serverVersion: result.version, dirty: false }
      const confirmed = await pullLatest(config, pushed, clinicId, online, false, adapter)
      if (confirmed.outcome.type === 'up-to-date' || confirmed.outcome.type === 'network') {
        return { outcome: { type: 'pushed', version: result.version }, meta: pushed }
      }
      return confirmed
    }

    if (resolution?.choice === 'local') return push({ ...meta, serverVersion: resolution.version })

    if (resolution?.choice === 'server') return pullLatest(config, { ...meta, dirty: false }, clinicId, online, true, adapter)

    const firstContactWithServer = meta.serverVersion === 0 && !config.clinicId
    if (firstContactWithServer) {
      const found = await readPull(config, null, 0, online, adapter)
      if (found.failure) return { outcome: found.failure, meta }
      if (found.document) {
        if (described.empty) {
          return {
            outcome: { type: 'pulled', version: found.version, document: found.document },
            meta: { ...meta, serverVersion: found.version, dirty: false },
          }
        }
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
