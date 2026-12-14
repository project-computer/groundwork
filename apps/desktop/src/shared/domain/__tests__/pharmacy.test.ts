import { describe, expect, it } from 'vitest'
import { allocateFromLedger, allocateStock, batchRemaining, ledgerWith, productOnHand, stockLedger, stockValueMinor } from '../pharmacy'
import type { Batch, StockMovement } from '../types'

const movement = (id: string, batchId: string, productId: string, quantityDelta: number): StockMovement => ({
  id,
  productId,
  batchId,
  type: 'purchase_received',
  quantityDelta,
  occurredAt: '2026-12-08T10:00:00.000Z',
  sourceType: 'purchase',
  sourceId: 'purchase-1',
  version: 1,
})

const batch = (id: string, productId: string, expiryDate?: string, unitCostMinor = 1000): Batch => ({
  id,
  productId,
  batchNumber: `LOT-${id}`,
  expiryDate,
  receivedAt: '2026-12-01T09:00:00.000Z',
  unitCostMinor,
  version: 1,
})

const TODAY = '2026-12-08'

describe('stockLedger', () => {
  it('reduces the ledger in one pass, matching a naive scan', () => {
    const movements = [
      movement('m1', 'b1', 'p1', 100),
      movement('m2', 'b1', 'p1', -30),
      movement('m3', 'b2', 'p1', 50),
      movement('m4', 'b3', 'p2', 10),
      movement('m5', 'b3', 'p2', -4),
    ]
    const ledger = stockLedger(movements)
    expect(ledger.byBatch.get('b1')).toBe(70)
    expect(ledger.byBatch.get('b2')).toBe(50)
    expect(ledger.byBatch.get('b3')).toBe(6)
    expect(ledger.byProduct.get('p1')).toBe(120)
    expect(ledger.byProduct.get('p2')).toBe(6)
    for (const movementRow of movements) {
      const naive = movements.reduce((total, row) => (row.batchId === movementRow.batchId ? total + row.quantityDelta : total), 0)
      expect(batchRemaining(movements, movementRow.batchId)).toBe(naive)
    }
  })

  it('answers zero for ids the ledger never saw', () => {
    const ledger = stockLedger([movement('m1', 'b1', 'p1', 5)])
    expect(batchRemaining([movement('m1', 'b1', 'p1', 5)], 'b2')).toBe(0)
    expect(productOnHand([movement('m1', 'b1', 'p1', 5)], 'p9')).toBe(0)
    expect(ledger.byBatch.get('b2')).toBeUndefined()
  })

  it('caches per movements array and re-derives for a new array', () => {
    const movements = [movement('m1', 'b1', 'p1', 10)]
    expect(stockLedger(movements)).toBe(stockLedger(movements))
    const grown = [...movements, movement('m2', 'b1', 'p1', -4)]
    expect(stockLedger(grown)).not.toBe(stockLedger(movements))
    expect(stockLedger(grown).byBatch.get('b1')).toBe(6)
  })
})

describe('ledgerWith', () => {
  it('applies in-flight movements without mutating the base', () => {
    const base = stockLedger([movement('m1', 'b1', 'p1', 100)])
    const next = ledgerWith(base, [movement('m2', 'b1', 'p1', -30)])
    expect(next.byBatch.get('b1')).toBe(70)
    expect(base.byBatch.get('b1')).toBe(100)
  })

  it('is how a cart holding one product twice cannot oversell', () => {
    const movements = [movement('m1', 'b1', 'p1', 10)]
    const batches = [batch('b1', 'p1')]
    let ledger = stockLedger(movements)
    const first = allocateFromLedger(batches, ledger, 'p1', 8, TODAY)
    expect(first.shortfall).toBe(0)
    ledger = ledgerWith(ledger, first.allocations.map((part) => movement('m2', part.batchId, 'p1', -part.quantity)))
    const second = allocateFromLedger(batches, ledger, 'p1', 8, TODAY)
    expect(second.available).toBe(2)
    expect(second.shortfall).toBe(6)
  })
})

describe('allocateFromLedger / allocateStock', () => {
  it('allocates first-expiry-first-out across batches', () => {
    const movements = [movement('m1', 'b-soon', 'p1', 5), movement('m2', 'b-late', 'p1', 10)]
    const batches = [batch('b-late', 'p1', '2028-01'), batch('b-soon', 'p1', '2027-01')]
    const allocation = allocateFromLedger(batches, stockLedger(movements), 'p1', 12, TODAY)
    expect(allocation.allocations).toEqual([
      { batchId: 'b-soon', quantity: 5 },
      { batchId: 'b-late', quantity: 7 },
    ])
    expect(allocation.available).toBe(15)
    expect(allocation.shortfall).toBe(0)
  })

  it('skips expired batches when allocating and counting availability', () => {
    const movements = [movement('m1', 'b-expired', 'p1', 50), movement('m2', 'b-good', 'p1', 20)]
    const batches = [batch('b-expired', 'p1', '2026-11'), batch('b-good', 'p1', '2027-06')]
    const allocation = allocateFromLedger(batches, stockLedger(movements), 'p1', 25, TODAY)
    expect(allocation.available).toBe(20)
    expect(allocation.shortfall).toBe(5)
    expect(allocation.allocations).toEqual([{ batchId: 'b-good', quantity: 20 }])
  })

  it('matches allocateStock on the same data', () => {
    const movements = [movement('m1', 'b1', 'p1', 30), movement('m2', 'b2', 'p1', 40)]
    const batches = [batch('b1', 'p1', '2027-03'), batch('b2', 'p1', '2028-09')]
    const data = { batches, stockMovements: movements }
    expect(allocateStock(data, 'p1', 45, TODAY)).toEqual(allocateFromLedger(batches, stockLedger(movements), 'p1', 45, TODAY))
  })
})

describe('stockValueMinor', () => {
  it('values remaining stock at batch cost', () => {
    const movements = [movement('m1', 'b1', 'p1', 10), movement('m2', 'b1', 'p1', -4), movement('m3', 'b2', 'p2', 3)]
    const batches = [batch('b1', 'p1', undefined, 1000), batch('b2', 'p2', undefined, 500)]
    expect(stockValueMinor({ batches, stockMovements: movements })).toBe(6 * 1000 + 3 * 500)
  })
})
