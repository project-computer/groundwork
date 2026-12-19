import type {
  DrainOptions,
  DrainSummary,
  EntityType,
  Mutation,
  OutboxWorker,
  OutboxWorkerOptions,
  PushResponse,
} from './types'

export const emptyDrainSummary = (): DrainSummary => ({
  pushed: 0,
  applied: 0,
  duplicates: 0,
  rejected: 0,
  failed: 0,
  conflicts: 0,
})

const defaultIdFactory = (): string => {
  const crypto = (globalThis as { crypto?: { randomUUID?: () => string } })
    .crypto
  return (
    crypto?.randomUUID?.() ??
    `mut-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
  )
}

export type CreateMutationInput = {
  entityType: EntityType
  entityId: string
  payload: Record<string, unknown>
  now?: number
  idFactory?: () => string
}

/** Builds the deterministic-id mutation that goes into the outbox. */
export const createMutation = ({
  entityType,
  entityId,
  payload,
  now = Date.now(),
  idFactory = defaultIdFactory,
}: CreateMutationInput): Mutation => ({
  mutation_id: idFactory(),
  entity_type: entityType,
  entity_id: entityId,
  payload,
  client_timestamp: now,
})

/**
 * Pushes one batch and reconciles the outbox with the server's per-mutation
 * results. Network failures back off exponentially; a rejected mutation stays
 * in the outbox as a conflict so the UI can offer the amendment dialog.
 */
export const drainOutbox = async (
  options: DrainOptions,
): Promise<DrainSummary> => {
  const {
    storage,
    transport,
    batchSize = 25,
    baseBackoffMs = 1_000,
    maxBackoffMs = 60_000,
  } = options
  const now = options.now?.() ?? Date.now()
  const rows = await storage.pending(batchSize, now)
  const summary = emptyDrainSummary()
  if (rows.length === 0) return summary
  summary.pushed = rows.length

  let response: PushResponse
  try {
    response = await transport.push(
      rows.map(
        ({
          mutation_id,
          entity_type,
          entity_id,
          payload,
          client_timestamp,
        }) => ({
          mutation_id,
          entity_type,
          entity_id,
          payload,
          client_timestamp,
        }),
      ),
    )
  } catch (error) {
    const attempts = Math.max(...rows.map((row) => row.attempts)) + 1
    const delay = Math.min(baseBackoffMs * 2 ** (attempts - 1), maxBackoffMs)
    await storage.markFailed(
      rows.map((row) => row.mutation_id),
      now + delay,
      'NETWORK',
      error instanceof Error ? error.message : 'network request failed',
    )
    summary.failed = rows.length
    return summary
  }

  const results = new Map(
    response.results.map((result) => [result.mutation_id, result]),
  )
  const settled: string[] = []

  for (const row of rows) {
    const result = results.get(row.mutation_id)
    if (result === undefined) {
      await storage.markFailed(
        [row.mutation_id],
        now + baseBackoffMs,
        'NO_RESULT',
        'server returned no result for this mutation',
      )
      summary.failed += 1
      continue
    }
    if (result.status === 'applied') {
      settled.push(row.mutation_id)
      summary.applied += 1
    } else if (result.status === 'duplicate') {
      settled.push(row.mutation_id)
      summary.duplicates += 1
    } else {
      await storage.markRejected(
        row.mutation_id,
        result.code ?? 'REJECTED',
        result.message ?? 'mutation rejected',
      )
      summary.rejected += 1
      summary.conflicts += 1
    }
  }

  if (settled.length > 0) await storage.markApplied(settled)
  return summary
}

/** Drains on an interval while the app is open. */
export const createOutboxWorker = (
  options: OutboxWorkerOptions,
): OutboxWorker => {
  const intervalMs = options.intervalMs ?? 5_000
  let timer: ReturnType<typeof setInterval> | null = null
  let running: Promise<DrainSummary> | null = null

  const drainNow = (): Promise<DrainSummary> => {
    if (running !== null) return running
    running = drainOutbox(options)
      .then((summary) => {
        options.onSummary?.(summary)
        return summary
      })
      .finally(() => {
        running = null
      })
    return running
  }

  return {
    start: () => {
      if (timer !== null) return
      timer = setInterval(() => {
        void drainNow()
      }, intervalMs)
      void drainNow()
    },
    stop: () => {
      if (timer !== null) {
        clearInterval(timer)
        timer = null
      }
    },
    drainNow,
  }
}
