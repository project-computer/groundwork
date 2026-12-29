import type {
  EntityRecord,
  Mutation,
  OutboxRow,
  StorageAdapter,
} from './types'

export type MemoryStorage = StorageAdapter & {
  outbox: Map<string, OutboxRow>
  entities: Map<string, EntityRecord>
  meta: Map<string, string>
}

/** In-memory StorageAdapter for tests, the web dev shell and previews. */
export const createMemoryStorage = (): MemoryStorage => {
  const outbox = new Map<string, OutboxRow>()
  const entities = new Map<string, EntityRecord>()
  const meta = new Map<string, string>()

  const rows = (): OutboxRow[] => [...outbox.values()]

  return {
    outbox,
    entities,
    meta,
    enqueue: async (mutations: Mutation[]) => {
      for (const mutation of mutations) {
        outbox.set(mutation.mutation_id, {
          ...mutation,
          attempts: 0,
          next_attempt_at: 0,
          status: 'pending',
          last_code: null,
          last_message: null,
        })
      }
    },
    pending: async (limit, now) =>
      rows()
        .filter((row) => row.status !== 'conflict' && row.next_attempt_at <= now)
        .sort((left, right) => left.client_timestamp - right.client_timestamp)
        .slice(0, limit),
    markApplied: async (mutationIds) => {
      for (const id of mutationIds) outbox.delete(id)
    },
    markRejected: async (mutationId, code, message) => {
      const row = outbox.get(mutationId)
      if (row === undefined) return
      outbox.set(mutationId, {
        ...row,
        status: 'conflict',
        last_code: code,
        last_message: message,
      })
    },
    markFailed: async (mutationIds, nextAttemptAt, code, message) => {
      for (const id of mutationIds) {
        const row = outbox.get(id)
        if (row === undefined) continue
        outbox.set(id, {
          ...row,
          status: 'failed',
          attempts: row.attempts + 1,
          next_attempt_at: nextAttemptAt,
          last_code: code,
          last_message: message,
        })
      }
    },
    applyPull: async (batch) => {
      for (const entity of batch.entities) {
        entities.set(`${entity.entity_type}:${entity.entity_id}`, entity)
      }
      meta.set('cursor', String(batch.cursor))
    },
    getMeta: async (key) => meta.get(key) ?? null,
    setMeta: async (key, value) => {
      meta.set(key, value)
    },
    countPending: async () =>
      rows().filter((row) => row.status !== 'conflict').length,
    countConflicts: async () =>
      rows().filter((row) => row.status === 'conflict').length,
  }
}
