export type EntityType =
  | 'owner'
  | 'patient'
  | 'visit'
  | 'visit_section'
  | 'visit_treatment'
  | 'visit_prescription'

/** Wire shape of one outbox mutation (matches the Rust `Mutation`). */
export type Mutation = {
  mutation_id: string
  entity_type: EntityType
  entity_id: string
  payload: Record<string, unknown>
  client_timestamp: number
}

export type OutboxStatus = 'pending' | 'failed' | 'conflict'

export type OutboxRow = Mutation & {
  attempts: number
  next_attempt_at: number
  status: OutboxStatus
  last_code: string | null
  last_message: string | null
}

export type PushResult = {
  mutation_id: string
  status: 'applied' | 'duplicate' | 'rejected'
  code: string | null
  message: string | null
}

export type PushResponse = {
  results: PushResult[]
  server_time: string
}

/** A pulled record, already flattened to a storage-friendly shape. */
export type EntityRecord = {
  entity_type: string
  entity_id: string
  data: Record<string, unknown>
  updated_at: string
}

export type PullBatch = {
  server_time: string
  cursor: number
  entities: EntityRecord[]
}

/** What the outbox needs from the API client. */
export type SyncTransport = {
  push: (mutations: Mutation[]) => Promise<PushResponse>
  pull: (since: number | null) => Promise<PullBatch>
}

/**
 * Platform persistence boundary. Web implements it over IndexedDB/OPFS
 * SQLite, mobile over expo-sqlite.
 */
export type StorageAdapter = {
  enqueue: (mutations: Mutation[]) => Promise<void>
  pending: (limit: number, now: number) => Promise<OutboxRow[]>
  markApplied: (mutationIds: string[]) => Promise<void>
  markRejected: (
    mutationId: string,
    code: string,
    message: string,
  ) => Promise<void>
  markFailed: (
    mutationIds: string[],
    nextAttemptAt: number,
    code: string,
    message: string,
  ) => Promise<void>
  applyPull: (batch: PullBatch) => Promise<void>
  getMeta: (key: string) => Promise<string | null>
  setMeta: (key: string, value: string) => Promise<void>
  countPending: () => Promise<number>
  countConflicts: () => Promise<number>
}

export type DrainOptions = {
  storage: StorageAdapter
  transport: SyncTransport
  batchSize?: number
  baseBackoffMs?: number
  maxBackoffMs?: number
  now?: () => number
}

export type DrainSummary = {
  pushed: number
  applied: number
  duplicates: number
  rejected: number
  failed: number
  conflicts: number
}

export type OutboxWorkerOptions = DrainOptions & {
  intervalMs?: number
  onSummary?: (summary: DrainSummary) => void
}

export type OutboxWorker = {
  start: () => void
  stop: () => void
  drainNow: () => Promise<DrainSummary>
}
