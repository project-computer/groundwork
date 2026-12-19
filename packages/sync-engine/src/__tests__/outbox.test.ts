import { describe, expect, it } from 'vitest'
import { createMemoryStorage } from '../memory-storage'
import { createMutation, drainOutbox } from '../outbox'
import type { Mutation, PullBatch, PushResponse, SyncTransport } from '../types'

const mutation = (id: string): Mutation =>
  createMutation({
    entityType: 'visit_section',
    entityId: 'visit-1',
    payload: { section: 'pe', pe_notes: 'HR 110' },
    now: 100,
    idFactory: () => id,
  })

const transportWith = (push: SyncTransport['push']): SyncTransport => ({
  push,
  pull: async (): Promise<PullBatch> => ({
    server_time: '2026-01-01T00:00:00Z',
    cursor: '2026-01-01T00:00:00Z',
    entities: [],
  }),
})

describe('drainOutbox', () => {
  it('marks applied and duplicate mutations as settled', async () => {
    const storage = createMemoryStorage()
    await storage.enqueue([mutation('m1'), mutation('m2')])
    const transport = transportWith(async (mutations): Promise<PushResponse> => ({
      results: mutations.map((row, index) => ({
        mutation_id: row.mutation_id,
        status: index === 0 ? 'applied' : 'duplicate',
        code: null,
        message: null,
      })),
      server_time: '2026-01-01T00:00:00Z',
    }))

    const summary = await drainOutbox({ storage, transport, now: () => 1_000 })

    expect(summary.applied).toBe(1)
    expect(summary.duplicates).toBe(1)
    expect(await storage.countPending()).toBe(0)
  })

  it('backs off exponentially when the push fails', async () => {
    const storage = createMemoryStorage()
    await storage.enqueue([mutation('m1')])
    const transport = transportWith(async () => {
      throw new Error('offline')
    })

    const summary = await drainOutbox({ storage, transport, now: () => 1_000 })

    expect(summary.failed).toBe(1)
    expect(await storage.pending(10, 1_999)).toHaveLength(0)
    const [row] = await storage.pending(10, 2_000)
    expect(row?.attempts).toBe(1)
    expect(row?.last_code).toBe('NETWORK')
  })

  it('keeps rejected mutations as conflicts instead of dropping them', async () => {
    const storage = createMemoryStorage()
    await storage.enqueue([mutation('m1')])
    const transport = transportWith(async (mutations): Promise<PushResponse> => ({
      results: mutations.map((row) => ({
        mutation_id: row.mutation_id,
        status: 'rejected',
        code: 'VISIT_LOCKED',
        message: 'visit is finalized',
      })),
      server_time: '2026-01-01T00:00:00Z',
    }))

    const summary = await drainOutbox({ storage, transport, now: () => 1_000 })

    expect(summary.conflicts).toBe(1)
    expect(await storage.countConflicts()).toBe(1)
    expect(await storage.countPending()).toBe(0)
  })
})
