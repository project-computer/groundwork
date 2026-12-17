import { describe, expect, it } from 'vitest'
import { createEmptyPharmacyState } from '../domain/pharmacy-document'
import type { SyncConfig } from '../sync/types'
import { initialPharmacySession, pharmacyReducer, syncAuthorityRefusal, type PharmacySession, type PharmacyStore } from '../store/pharmacy-reducer'

const config: SyncConfig = { url: 'http://localhost:8787', deviceName: 'Phone', token: 't', clinicId: 'pharmacy-1' }

const session = (patch: Partial<PharmacySession>): PharmacySession => ({ ...initialPharmacySession, syncConfig: config, ...patch })

const store = (patch: Partial<PharmacySession>): PharmacyStore => ({ data: createEmptyPharmacyState(), session: session(patch) })

const ports = { id: { newId: (() => { let n = 0; return () => `id-${++n}` })() }, clock: { now: () => new Date('2026-02-01T09:00:00Z') } }

describe('syncAuthorityRefusal (#99 gate matrix)', () => {
  it('allows the action when sync is off or the last sync succeeded', () => {
    expect(syncAuthorityRefusal({ syncStatus: 'disabled' })).toBeNull()
    expect(syncAuthorityRefusal(session({ syncStatus: 'synced' }))).toBeNull()
  })

  it.each([
    ['pending', 'sync.in_progress'],
    ['syncing', 'sync.in_progress'],
    ['offline', 'sync.offline'],
    ['conflict', 'sync.conflict'],
    ['revoked', 'sync.revoked'],
    ['failed', 'sync.required'],
  ] as const)('refuses %s with %s', (syncStatus, code) => {
    const refusal = syncAuthorityRefusal(session({ syncStatus }))
    expect(refusal?.code).toBe(code)
    expect(refusal?.message.length).toBeGreaterThan(0)
  })

  it('never-synced (pending) is refused, and the reducer enforces the same matrix', () => {
    const offline = store({ syncStatus: 'offline' })
    const rejected = pharmacyReducer(offline, { type: 'stockAdjust', batchId: 'missing', kind: 'damaged', quantityDelta: -1, reason: 'x' }, ports)
    expect(rejected.session.lastRejection?.code).toBe('sync.offline')
    expect(rejected.data).toEqual(offline.data)
  })

  it('drafts stay allowed offline: saleHold is accepted with no sync authority', () => {
    const offline = store({ syncStatus: 'offline' })
    const next = pharmacyReducer(offline, { type: 'saleHold', kind: 'retail', lines: [{ productId: undefined, description: 'Consultation', quantity: 1, unitPriceMinor: 500 }], discountMinor: 0 }, ports)
    expect(next.session.lastRejection).toBeUndefined()
    expect(next.data.sales).toHaveLength(1)
    expect(next.data.sales[0]?.status).toBe('open')
  })
})
