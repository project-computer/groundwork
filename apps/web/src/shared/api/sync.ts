/**
 * Device-local sync bookkeeping, the entity-staged outbox and the HTTP
 * transport over `/v1/sync/push` + `/v1/sync/pull` (ADR-0051).
 *
 * The clinic document stays the local source of truth. Saves are diffed into
 * row-level idempotent Mutations in an outbox (localStorage) and drained in
 * order; the server answers per mutation (`applied`, `duplicate`, `rejected`).
 * Pulls advance a change-log sequence cursor and merge returned rows back into
 * the document.
 */

import { createApiClient, type ApiClient, type ApiError } from '@vetcare/api-client'
import type { Mutation, OutboxRow } from '@vetcare/sync-engine'
import type { SyncConfig, SyncMeta, SyncOutcome, SyncRejectedMutation } from '@clinic-core/sync/types'

export type { SyncConfig, SyncMeta, SyncOutcome, SyncRejectedMutation } from '@clinic-core/sync/types'

export interface SyncDevice {
  deviceId: string
  name: string
  registeredAt: string
  lastSeenAt: string
  revoked: boolean
}

const CONFIG_KEY = 'vetcare:sync:config:v1'
const META_KEY = 'vetcare:sync:meta:v1'
const OUTBOX_KEY = 'vetcare:sync:outbox:v1'

type StoredOutboxRow = OutboxRow & { sent?: boolean }

const emptySyncMeta = (): SyncMeta => ({ deviceId: crypto.randomUUID(), serverVersion: 0, dirty: false })

export const loadSyncConfig = (): SyncConfig | null => {
  try {
    const raw = window.localStorage.getItem(CONFIG_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<SyncConfig> | null
    return parsed && typeof parsed.url === 'string' && parsed.url.trim()
      ? {
          url: parsed.url.trim(),
          token: typeof parsed.token === 'string' && parsed.token.trim() ? parsed.token.trim() : undefined,
          deviceName: typeof parsed.deviceName === 'string' && parsed.deviceName.trim() ? parsed.deviceName : 'This device',
          clinicId: typeof parsed.clinicId === 'string' && parsed.clinicId.trim() ? parsed.clinicId.trim() : undefined,
          deviceId: typeof parsed.deviceId === 'string' && parsed.deviceId.trim() ? parsed.deviceId.trim() : undefined,
        }
      : null
  } catch {
    return null
  }
}

export const saveSyncConfig = (config: SyncConfig | null): void => {
  if (config) window.localStorage.setItem(CONFIG_KEY, JSON.stringify(config))
  else window.localStorage.removeItem(CONFIG_KEY)
}

/** Loads this device's sync bookkeeping, creating it on first use. */
export const loadSyncMeta = (): SyncMeta => {
  try {
    const raw = window.localStorage.getItem(META_KEY)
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

export const saveSyncMeta = (meta: SyncMeta): void => {
  window.localStorage.setItem(META_KEY, JSON.stringify(meta))
}

const baseUrl = (config: SyncConfig): string => config.url.replace(/\/+$/, '')

const normaliseUrl = (url: string): string => url.trim().replace(/\/+$/, '')

export type EnrolmentResult =
  | { ok: true; deviceId: string; clinicId: string; token: string }
  | { ok: false; message: string }

/** Exchanges the clinic enrolment token for this device's own bearer token. */
const SECURE_URL_MESSAGE = 'Enter the server address starting with https:// (http:// is only allowed for localhost).'

const isSecureServerUrl = (target: string): boolean => {
  try {
    const parsed = new URL(target)
    if (parsed.username || parsed.password) return false
    if (parsed.protocol === 'https:') return true
    if (parsed.protocol === 'http:') {
      return ['localhost', '127.0.0.1', '[::1]', '10.0.2.2'].includes(parsed.hostname)
    }
    return false
  } catch {
    return false
  }
}

export const enrolDevice = async (url: string, deviceName: string, enrolmentToken: string): Promise<EnrolmentResult> => {
  const target = normaliseUrl(url)
  if (!isSecureServerUrl(target)) return { ok: false, message: SECURE_URL_MESSAGE }
  if (!deviceName.trim()) return { ok: false, message: 'Enter a name for this device.' }
  if (!enrolmentToken.trim()) return { ok: false, message: 'Enter the enrolment token from the clinic administrator.' }
  try {
    const response = await runWithTimeout(() =>
      fetch(`${target}/v1/devices/enrol`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ enrolment_token: enrolmentToken.trim(), device_name: deviceName.trim() }),
      }),
    )
    if (!response.ok) {
      if (response.status === 401) return { ok: false, message: 'The enrolment token was refused. Check it with the clinic administrator.' }
      if (response.status === 429) return { ok: false, message: 'Too many enrolment attempts. Wait a minute and try again.' }
      const body = (await response.json().catch(() => null)) as { message?: string } | null
      return { ok: false, message: body?.message || `The server refused enrolment (${response.status}).` }
    }
    const body = (await response.json()) as { device_id?: string; clinic_id?: string; device_token?: string }
    if (!body.device_id || !body.clinic_id || !body.device_token) return { ok: false, message: 'The server returned an incomplete enrolment response.' }
    return { ok: true, deviceId: body.device_id, clinicId: body.clinic_id, token: body.device_token }
  } catch {
    return { ok: false, message: 'The sync server could not be reached. Check the address and connection.' }
  }
}

export const createClinicApi = (config: SyncConfig): ApiClient => createApiClient({ baseUrl: baseUrl(config), token: config.token })

const REQUEST_TIMEOUT_MS = 30_000

const authHeaders = (config: SyncConfig, json = false): Record<string, string> => {
  const headers: Record<string, string> = {}
  if (json) headers['Content-Type'] = 'application/json'
  if (config.token) headers.Authorization = `Bearer ${config.token}`
  return headers
}

// --- outbox ------------------------------------------------------------------

const isStoredRow = (value: unknown): value is StoredOutboxRow => {
  if (!value || typeof value !== 'object') return false
  const row = value as Record<string, unknown>
  return (
    typeof row.mutation_id === 'string' &&
    typeof row.entity_type === 'string' &&
    typeof row.entity_id === 'string' &&
    typeof row.payload === 'object' &&
    row.payload !== null &&
    !Array.isArray(row.payload)
  )
}

export const loadOutbox = (): StoredOutboxRow[] => {
  try {
    const raw = window.localStorage.getItem(OUTBOX_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? parsed.filter(isStoredRow) : []
  } catch {
    return []
  }
}

const saveOutbox = (rows: StoredOutboxRow[]): void => {
  try {
    if (rows.length === 0) window.localStorage.removeItem(OUTBOX_KEY)
    else window.localStorage.setItem(OUTBOX_KEY, JSON.stringify(rows))
  } catch {
    // Quota errors leave the outbox untouched; the document save banner reports storage pressure.
  }
}

const mergePayload = (existing: Record<string, unknown>, incoming: Record<string, unknown>): Record<string, unknown> => {
  const merged: Record<string, unknown> = { ...existing, ...incoming }
  if (merged.section === 'plan') {
    if ('clear_follow_up_date' in incoming && incoming.clear_follow_up_date === true) delete merged.follow_up_date
    if ('follow_up_date' in incoming) delete merged.clear_follow_up_date
  }
  return merged
}

const canCoalesce = (row: StoredOutboxRow, mutation: Mutation): boolean => {
  if (row.status !== 'pending' || row.attempts > 0 || row.sent === true) return false
  if (row.entity_type !== mutation.entity_type || row.entity_id !== mutation.entity_id) return false
  if (row.payload.section !== undefined || mutation.payload.section !== undefined) return row.payload.section === mutation.payload.section
  const rowDeleted = row.payload.deleted === true
  const nextDeleted = mutation.payload.deleted === true
  return !rowDeleted && !nextDeleted
}

/** Stages freshly diffed mutations, coalescing unsent updates for the same entity. */
export const enqueueClinicMutations = (mutations: Mutation[]): void => {
  if (mutations.length === 0) return
  const rows = loadOutbox()
  const known = new Set(rows.map((row) => row.mutation_id))
  for (const mutation of mutations) {
    if (known.has(mutation.mutation_id)) continue
    const existing = rows.find((row) => canCoalesce(row, mutation))
    if (existing) {
      existing.payload = mergePayload(existing.payload, mutation.payload)
      existing.client_timestamp = mutation.client_timestamp
      continue
    }
    rows.push({ ...mutation, attempts: 0, next_attempt_at: 0, status: 'pending', last_code: null, last_message: null, sent: false })
    known.add(mutation.mutation_id)
  }
  saveOutbox(rows)
}

export const clearOutbox = (): void => saveOutbox([])

/** Drops queued work for a discarded Draft Visit (and its child rows). */
export const purgeOutboxForVisit = (visitId: string): void => {
  saveOutbox(loadOutbox().filter((row) => row.entity_id !== visitId && row.payload.visit_id !== visitId))
}

export const pendingMutationCount = (): number => loadOutbox().filter((row) => row.status !== 'conflict').length

export const conflictMutations = (): SyncRejectedMutation[] =>
  loadOutbox()
    .filter((row) => row.status === 'conflict')
    .map((row) => ({
      mutationId: row.mutation_id,
      entityType: row.entity_type,
      entityId: row.entity_id,
      code: row.last_code ?? 'REJECTED',
      message: row.last_message ?? 'The server rejected this change.',
    }))

export const discardRejectedMutations = (): void => {
  saveOutbox(loadOutbox().filter((row) => row.status !== 'conflict'))
}

type OutboxUpdate = (row: StoredOutboxRow) => StoredOutboxRow

/** Applies one batch's row updates (or deletions, for null) with a single outbox write. */
const applyOutboxUpdates = (updates: Map<string, OutboxUpdate | null>): void => {
  if (updates.size === 0) return
  saveOutbox(
    loadOutbox().flatMap((row) => {
      const update = updates.get(row.mutation_id)
      if (update === undefined) return [row]
      return update === null ? [] : [update(row)]
    }),
  )
}

export type DrainOutcome =
  | { kind: 'done'; applied: number; duplicates: number; rejected: number }
  | { kind: 'network' }
  | { kind: 'revoked' }
  | { kind: 'invalid'; message: string }

const apiErrorMessage = (error: ApiError): string => {
  if (error.status === 401) return 'The sync server refused the device token (401). Check the token in Settings and sync again.'
  if (error.status === 413) return 'The change batch is larger than the sync server accepts.'
  return error.message || `The sync server refused the change (${error.status}).`
}

const isApiError = (error: unknown): error is ApiError => typeof error === 'object' && error !== null && 'status' in error && 'code' in error

/** Pushes all pending outbox rows in batches. Conflicts stay for Needs review. */
export const drainClinicOutbox = async (client: ApiClient): Promise<DrainOutcome> => {
  let applied = 0
  let duplicates = 0
  let rejected = 0
  for (let batch = 0; batch < 50; batch += 1) {
    const now = Date.now()
    const stored = loadOutbox()
    const rows = stored
      .filter((row) => row.status !== 'conflict' && row.next_attempt_at <= now)
      .toSorted((left, right) => left.client_timestamp - right.client_timestamp)
      .slice(0, 100)
    if (rows.length === 0) break
    // Persist the sent flag before the request so edits made while it is in
    // flight enqueue a new row instead of coalescing into the row being pushed.
    for (const row of rows) row.sent = true
    saveOutbox(stored)
    const mutations: Mutation[] = rows.map(({ mutation_id, entity_type, entity_id, payload, client_timestamp }) => ({
      mutation_id,
      entity_type,
      entity_id,
      payload,
      client_timestamp,
    }))
    let response
    try {
      // Batches are pushed in order so the server sees the same causal order.
      // oxlint-disable-next-line eslint/no-await-in-loop
      response = await client.push(mutations)
    } catch (error) {
      if (isApiError(error)) {
        if (error.status === 401 || error.status === 403) return { kind: 'revoked' }
        if (error.status >= 400 && error.status < 500) {
          return { kind: 'invalid', message: apiErrorMessage(error) }
        }
      }
      const message = error instanceof Error ? error.message : 'network request failed'
      const updates = new Map<string, OutboxUpdate | null>()
      for (const row of rows) {
        updates.set(row.mutation_id, (current) => ({ ...current, status: 'failed', attempts: current.attempts + 1, next_attempt_at: Date.now(), last_code: 'NETWORK', last_message: message }))
      }
      applyOutboxUpdates(updates)
      return { kind: 'network' }
    }
    const results = new Map(response.results.map((result) => [result.mutation_id, result]))
    const updates = new Map<string, OutboxUpdate | null>()
    for (const row of rows) {
      const result = results.get(row.mutation_id)
      if (result === undefined) {
        updates.set(row.mutation_id, (current) => ({ ...current, status: 'failed', attempts: current.attempts + 1, next_attempt_at: Date.now() + 1000, last_code: 'NO_RESULT', last_message: 'server returned no result for this mutation' }))
        continue
      }
      if (result.status === 'applied') {
        updates.set(row.mutation_id, null)
        applied += 1
      } else if (result.status === 'duplicate') {
        updates.set(row.mutation_id, null)
        duplicates += 1
      } else {
        updates.set(row.mutation_id, (current) => ({
          ...current,
          status: 'conflict',
          sent: true,
          last_code: result.code ?? 'REJECTED',
          last_message: result.message ?? 'mutation rejected',
        }))
        rejected += 1
      }
    }
    applyOutboxUpdates(updates)
  }
  return { kind: 'done', applied, duplicates, rejected }
}

// --- HTTP helpers -------------------------------------------------------------

export const syncErrorOutcome = (error: unknown, online = true): SyncOutcome => {
  if (isApiError(error)) {
    if (error.status === 401 || error.status === 403) return { type: 'revoked' }
    return { type: 'invalid', message: apiErrorMessage(error) }
  }
  return { type: 'network', online }
}

export const runWithTimeout = async <T>(run: () => Promise<T>): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | null = null
  try {
    return await Promise.race([
      run(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new TypeError('The sync server did not respond in time.')), REQUEST_TIMEOUT_MS)
      }),
    ])
  } finally {
    if (timer !== null) clearTimeout(timer)
  }
}

// --- device management --------------------------------------------------------

/** Null when the list could not be fetched. */
export const listDevices = async (config: SyncConfig): Promise<SyncDevice[] | null> => {
  try {
    const response = await fetch(`${baseUrl(config)}/v1/devices`, { headers: authHeaders(config) })
    if (!response.ok) return null
    const rows = (await response.json()) as Array<{
      id: string
      name: string
      enrolled_at: string
      last_seen_at: string
      revoked_at: string | null
    }>
    return rows.map((row) => ({
      deviceId: row.id,
      name: row.name,
      registeredAt: row.enrolled_at,
      lastSeenAt: row.last_seen_at,
      revoked: row.revoked_at !== null,
    }))
  } catch {
    return null
  }
}

export const revokeDevice = async (config: SyncConfig, deviceId: string): Promise<boolean> => {
  try {
    const response = await fetch(`${baseUrl(config)}/v1/devices/${encodeURIComponent(deviceId)}`, {
      method: 'DELETE',
      headers: authHeaders(config),
    })
    return response.ok
  } catch {
    return false
  }
}

// --- lifecycle calls (online actions) ----------------------------------------

export const finalizeVisitOnServer = async (client: ApiClient, visitId: string, finalizedBy: string): Promise<{ finalizedAt: string }> => {
  const visit = await runWithTimeout(() => client.finalizeVisit(visitId, { finalized_by: finalizedBy }))
  return { finalizedAt: visit.finalized_at ?? new Date().toISOString() }
}

export const amendVisitOnServer = async (
  client: ApiClient,
  visitId: string,
  input: { id: string; authorId: string; reason: string; content: string },
): Promise<{ id: string; visitId: string; authorId: string; reason: string; content: string; createdAt: string }> => {
  const amendment = await runWithTimeout(() =>
    client.amendVisit(visitId, {
      id: input.id,
      author_id: input.authorId,
      reason: input.reason,
      content: input.content,
    }),
  )
  return {
    id: amendment.id,
    visitId: amendment.visit_id,
    authorId: amendment.author_id,
    reason: amendment.reason,
    content: amendment.content,
    createdAt: amendment.created_at,
  }
}
