/**
 * Shared wire types for the entity sync outbox (ADR-0051). The live outbox
 * lives in `apps/web/src/shared/api/sync.ts`; these types keep the web client
 * and shared clinic-core mutations aligned with the API's sync contract.
 */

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
