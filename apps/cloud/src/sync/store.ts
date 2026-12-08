/**
 * The Worker's authoritative sync store: the same tables and behaviour as
 * `apps/sync-server/src/store.rs`, over D1 instead of SQLite/PostgreSQL.
 *
 * The one structural difference is chunking (see chunks.ts): `clinics.content`
 * and `revisions.content` keep the first chunk, and `clinic_chunks` /
 * `revision_chunks` keep the rest, because D1's row limit is 2 MB.
 */
import type { D1Database, D1PreparedStatement } from '../env.ts'
import { nowIso, sha256Hex, toHex } from '../http.ts'
import { splitText } from './chunks.ts'

export const DEVICE_REVOKED = 'device_revoked'
export const CLINIC_AMBIGUOUS = 'clinic_ambiguous'

/** Revisions kept per clinic; a daily cron trims the rest. */
export const REVISIONS_KEPT = 50

export interface Device {
  deviceId: string
  name: string
  registeredAt: string
  lastSeenAt: string
  revoked: boolean
}

export interface DeviceAuth {
  clinicId: string
  deviceId: string
  revoked: boolean
}

export interface DeviceRegistration {
  deviceId: string
  name: string
  token: string
}

export interface PullResult {
  clinicId: string | null
  version: number
  document: unknown | null
  updatedAt: string | null
}

export type PushOutcome =
  | { kind: 'accepted'; version: number; duplicate: boolean }
  | { kind: 'conflict'; version: number }
  | { kind: 'revoked' }

export type PullAny = { kind: 'ok'; result: PullResult } | { kind: 'ambiguous' }
export type RegisterOutcome = { kind: 'registered'; registration: DeviceRegistration } | { kind: 'revoked' }

export interface PushInput {
  clinicId: string
  deviceId: string
  deviceName: string
  baseVersion: number
  requestId: string
  document: unknown
}

const SCHEMA: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS clinics (
     id              TEXT PRIMARY KEY,
     version         INTEGER NOT NULL,
     content         TEXT NOT NULL,
     updated_at      TEXT NOT NULL,
     updated_by      TEXT NOT NULL,
     last_request_id TEXT
   )`,
  `CREATE TABLE IF NOT EXISTS clinic_chunks (
     clinic_id   TEXT NOT NULL,
     chunk_index INTEGER NOT NULL,
     content     TEXT NOT NULL,
     PRIMARY KEY (clinic_id, chunk_index)
   )`,
  `CREATE TABLE IF NOT EXISTS devices (
     clinic_id     TEXT NOT NULL,
     device_id     TEXT NOT NULL,
     name          TEXT NOT NULL,
     registered_at TEXT NOT NULL,
     last_seen_at  TEXT NOT NULL,
     revoked       INTEGER NOT NULL DEFAULT 0,
     token_hash    TEXT,
     PRIMARY KEY (clinic_id, device_id)
   )`,
  `CREATE TABLE IF NOT EXISTS revisions (
     clinic_id  TEXT NOT NULL,
     version    INTEGER NOT NULL,
     content    TEXT NOT NULL,
     device_id  TEXT NOT NULL,
     created_at TEXT NOT NULL,
     PRIMARY KEY (clinic_id, version)
   )`,
  `CREATE TABLE IF NOT EXISTS revision_chunks (
     clinic_id   TEXT NOT NULL,
     version     INTEGER NOT NULL,
     chunk_index INTEGER NOT NULL,
     content     TEXT NOT NULL,
     PRIMARY KEY (clinic_id, version, chunk_index)
   )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS devices_token_hash
     ON devices (token_hash) WHERE token_hash IS NOT NULL`,
]

const schemaCache = new WeakMap<D1Database, Promise<void>>()

/** Runs the idempotent DDL once per D1 binding (once per isolate in production). */
export const ensureSchema = (db: D1Database): Promise<void> => {
  const existing = schemaCache.get(db)
  if (existing) return existing
  const pending = (async () => {
    for (const statement of SCHEMA) {
      // Sequential on purpose: D1 runs one statement at a time.
      // oxlint-disable-next-line no-await-in-loop
      await db.prepare(statement).run()
    }
  })().catch((error) => {
    schemaCache.delete(db)
    throw error
  })
  schemaCache.set(db, pending)
  return pending
}

export const newDeviceToken = (): string =>
  `vt_${toHex(crypto.getRandomValues(new Uint8Array(32)))}`

export const hashToken = (token: string): Promise<string> => sha256Hex(token)

const chunkRows = (
  db: D1Database,
  table: 'clinic_chunks' | 'revision_chunks',
  keys: readonly unknown[],
  chunks: readonly string[],
): D1PreparedStatement[] => {
  const keyColumns = table === 'clinic_chunks' ? 'clinic_id' : 'clinic_id, version'
  const keyPlaceholders = keys.map((_, index) => `?${index + 1}`).join(', ')
  return chunks.slice(1).map((chunk, index) =>
    db
      .prepare(
        `INSERT INTO ${table} (${keyColumns}, chunk_index, content)
         VALUES (${keyPlaceholders}, ?${keys.length + 1}, ?${keys.length + 2})`,
      )
      .bind(...keys, index + 1, chunk),
  )
}

const readClinicContent = async (db: D1Database, clinicId: string, first: string): Promise<string> => {
  const { results } = await db
    .prepare(`SELECT content FROM clinic_chunks WHERE clinic_id = ?1 ORDER BY chunk_index`)
    .bind(clinicId)
    .all<{ content: string }>()
  return [first, ...(results ?? []).map((row) => row.content)].join('')
}

const writeClinicContent = (
  db: D1Database,
  clinicId: string,
  chunks: readonly string[],
): D1PreparedStatement[] => [
  db.prepare(`DELETE FROM clinic_chunks WHERE clinic_id = ?1`).bind(clinicId),
  ...chunkRows(db, 'clinic_chunks', [clinicId], chunks),
]

const writeRevisionContent = (
  db: D1Database,
  clinicId: string,
  version: number,
  chunks: readonly string[],
): D1PreparedStatement[] => chunkRows(db, 'revision_chunks', [clinicId, version], chunks)

export const pushDocument = async (db: D1Database, input: PushInput): Promise<PushOutcome> => {
  await ensureSchema(db)
  const { clinicId, deviceId, deviceName, baseVersion, requestId } = input
  const stamp = nowIso()

  const device = await db
    .prepare(`SELECT revoked FROM devices WHERE clinic_id = ?1 AND device_id = ?2`)
    .bind(clinicId, deviceId)
    .first<{ revoked: number }>()
  if (device && Number(device.revoked) !== 0) return { kind: 'revoked' }
  const deviceStatements = device
    ? [
        db
          .prepare(`UPDATE devices SET last_seen_at = ?1, name = ?2 WHERE clinic_id = ?3 AND device_id = ?4`)
          .bind(stamp, deviceName, clinicId, deviceId),
      ]
    : [
        db
          .prepare(
            `INSERT INTO devices (clinic_id, device_id, name, registered_at, last_seen_at, revoked)
             VALUES (?1, ?2, ?3, ?4, ?4, 0)`,
          )
          .bind(clinicId, deviceId, deviceName, stamp),
      ]

  const existing = await db
    .prepare(`SELECT version, last_request_id FROM clinics WHERE id = ?1`)
    .bind(clinicId)
    .first<{ version: number; last_request_id: string | null }>()

  const content = JSON.stringify(input.document)
  const chunks = splitText(content)

  if (existing) {
    const version = Number(existing.version)
    if (existing.last_request_id === requestId) {
      await db.batch(deviceStatements)
      return { kind: 'accepted', version, duplicate: true }
    }
    if (baseVersion !== version) {
      await db.batch(deviceStatements)
      return { kind: 'conflict', version }
    }
    const next = version + 1
    await db.batch([
      ...deviceStatements,
      db
        .prepare(
          `UPDATE clinics
              SET version = ?1, content = ?2, updated_at = ?3, updated_by = ?4, last_request_id = ?5
            WHERE id = ?6`,
        )
        .bind(next, chunks[0]!, stamp, deviceId, requestId, clinicId),
      ...writeClinicContent(db, clinicId, chunks),
      db
        .prepare(
          `INSERT INTO revisions (clinic_id, version, content, device_id, created_at)
           VALUES (?1, ?2, ?3, ?4, ?5)`,
        )
        .bind(clinicId, next, chunks[0]!, deviceId, stamp),
      ...writeRevisionContent(db, clinicId, next, chunks),
    ])
    return { kind: 'accepted', version: next, duplicate: false }
  }

  if (baseVersion !== 0) {
    await db.batch(deviceStatements)
    return { kind: 'conflict', version: 0 }
  }
  await db.batch([
    ...deviceStatements,
    db
      .prepare(
        `INSERT INTO clinics (id, version, content, updated_at, updated_by, last_request_id)
         VALUES (?1, 1, ?2, ?3, ?4, ?5)`,
      )
      .bind(clinicId, chunks[0]!, stamp, deviceId, requestId),
    ...writeClinicContent(db, clinicId, chunks),
    db
      .prepare(
        `INSERT INTO revisions (clinic_id, version, content, device_id, created_at)
         VALUES (?1, 1, ?2, ?3, ?4)`,
      )
      .bind(clinicId, chunks[0]!, deviceId, stamp),
    ...writeRevisionContent(db, clinicId, 1, chunks),
  ])
  return { kind: 'accepted', version: 1, duplicate: false }
}

export const pullDocument = async (
  db: D1Database,
  clinicId: string,
  since: number,
): Promise<PullResult> => {
  await ensureSchema(db)
  const row = await db
    .prepare(`SELECT version, content, updated_at FROM clinics WHERE id = ?1`)
    .bind(clinicId)
    .first<{ version: number; content: string; updated_at: string }>()
  if (!row) return { clinicId, version: 0, document: null, updatedAt: null }
  const version = Number(row.version)
  if (version <= since) return { clinicId, version, document: null, updatedAt: row.updated_at }
  const content = await readClinicContent(db, clinicId, row.content)
  return { clinicId, version, document: JSON.parse(content), updatedAt: row.updated_at }
}

/** Answers a caller that does not know the clinic id: never guesses between clinics. */
export const pullAnyDocument = async (db: D1Database, since: number): Promise<PullAny> => {
  await ensureSchema(db)
  const { results } = await db
    .prepare(`SELECT id FROM clinics ORDER BY id LIMIT 2`)
    .all<{ id: string }>()
  if (!results?.length) {
    return { kind: 'ok', result: { clinicId: null, version: 0, document: null, updatedAt: null } }
  }
  if (results.length > 1) return { kind: 'ambiguous' }
  return { kind: 'ok', result: await pullDocument(db, results[0]!.id, since) }
}

export const listDevices = async (db: D1Database, clinicId: string): Promise<Device[]> => {
  await ensureSchema(db)
  const { results } = await db
    .prepare(
      `SELECT device_id, name, registered_at, last_seen_at, revoked
         FROM devices WHERE clinic_id = ?1 ORDER BY registered_at`,
    )
    .bind(clinicId)
    .all<{ device_id: string; name: string; registered_at: string; last_seen_at: string; revoked: number }>()
  return (results ?? []).map((row) => ({
    deviceId: row.device_id,
    name: row.name,
    registeredAt: row.registered_at,
    lastSeenAt: row.last_seen_at,
    revoked: Number(row.revoked) !== 0,
  }))
}

/** False when the device was never registered for this clinic. */
export const revokeDevice = async (
  db: D1Database,
  clinicId: string,
  deviceId: string,
): Promise<boolean> => {
  await ensureSchema(db)
  const result = await db
    .prepare(`UPDATE devices SET revoked = 1 WHERE clinic_id = ?1 AND device_id = ?2`)
    .bind(clinicId, deviceId)
    .run()
  return Number(result.meta.changes ?? 0) > 0
}

/** Creates a device or rotates its token; the plaintext token is returned once. */
export const registerDevice = async (
  db: D1Database,
  clinicId: string,
  deviceId: string,
  name: string,
): Promise<RegisterOutcome> => {
  await ensureSchema(db)
  const token = newDeviceToken()
  const tokenHash = await hashToken(token)
  const stamp = nowIso()
  const existing = await db
    .prepare(`SELECT revoked FROM devices WHERE clinic_id = ?1 AND device_id = ?2`)
    .bind(clinicId, deviceId)
    .first<{ revoked: number }>()
  if (existing && Number(existing.revoked) !== 0) return { kind: 'revoked' }
  if (existing) {
    await db
      .prepare(`UPDATE devices SET name = ?1, token_hash = ?2 WHERE clinic_id = ?3 AND device_id = ?4`)
      .bind(name, tokenHash, clinicId, deviceId)
      .run()
  } else {
    await db
      .prepare(
        `INSERT INTO devices (clinic_id, device_id, name, registered_at, last_seen_at, revoked, token_hash)
         VALUES (?1, ?2, ?3, ?4, ?4, 0, ?5)`,
      )
      .bind(clinicId, deviceId, name, stamp, tokenHash)
      .run()
  }
  return { kind: 'registered', registration: { deviceId, name, token } }
}

export const deviceByToken = async (
  db: D1Database,
  tokenHash: string,
): Promise<DeviceAuth | null> => {
  await ensureSchema(db)
  const row = await db
    .prepare(`SELECT clinic_id, device_id, revoked FROM devices WHERE token_hash = ?1`)
    .bind(tokenHash)
    .first<{ clinic_id: string; device_id: string; revoked: number }>()
  return row
    ? { clinicId: row.clinic_id, deviceId: row.device_id, revoked: Number(row.revoked) !== 0 }
    : null
}

/**
 * Keeps the newest `keep` revisions per clinic. The scheduled handler runs it
 * once a day; without it the revision history grows with every push.
 */
export const trimRevisions = async (db: D1Database, keep = REVISIONS_KEPT): Promise<number> => {
  await ensureSchema(db)
  const [trimmed] = await db.batch([
    db
      .prepare(
        `DELETE FROM revisions WHERE rowid IN (
           SELECT rowid FROM (
             SELECT rowid, ROW_NUMBER() OVER (PARTITION BY clinic_id ORDER BY version DESC) AS rank
               FROM revisions
           ) WHERE rank > ?1
         )`,
      )
      .bind(keep),
    db.prepare(
      `DELETE FROM revision_chunks WHERE NOT EXISTS (
         SELECT 1 FROM revisions r
          WHERE r.clinic_id = revision_chunks.clinic_id AND r.version = revision_chunks.version
       )`,
    ),
  ])
  return Number(trimmed?.meta.changes ?? 0)
}
