import type { Batch, StockMovement } from './pharmacy-document'

interface StockData {
  batches: Batch[]
  stockMovements: StockMovement[]
}

export interface StockLedger {
  byBatch: Map<string, number>
  byProduct: Map<string, number>
}

const ledgerCache = new WeakMap<StockMovement[], StockLedger>()

export const stockLedger = (movements: StockMovement[]): StockLedger => {
  const cached = ledgerCache.get(movements)
  if (cached) return cached
  const byBatch = new Map<string, number>()
  const byProduct = new Map<string, number>()
  for (const movement of movements) {
    byBatch.set(movement.batchId, (byBatch.get(movement.batchId) ?? 0) + movement.quantityDelta)
    byProduct.set(movement.productId, (byProduct.get(movement.productId) ?? 0) + movement.quantityDelta)
  }
  const ledger = { byBatch, byProduct }
  ledgerCache.set(movements, ledger)
  return ledger
}

export const ledgerWith = (base: StockLedger, movements: StockMovement[]): StockLedger => {
  const byBatch = new Map(base.byBatch)
  const byProduct = new Map(base.byProduct)
  for (const movement of movements) {
    byBatch.set(movement.batchId, (byBatch.get(movement.batchId) ?? 0) + movement.quantityDelta)
    byProduct.set(movement.productId, (byProduct.get(movement.productId) ?? 0) + movement.quantityDelta)
  }
  return { byBatch, byProduct }
}

export const batchRemaining = (movements: StockMovement[], batchId: string): number =>
  stockLedger(movements).byBatch.get(batchId) ?? 0

export const productOnHand = (movements: StockMovement[], productId: string): number =>
  stockLedger(movements).byProduct.get(productId) ?? 0

export const isExpired = (expiryDate: string | undefined, today: string): boolean =>
  expiryDate !== undefined && expiryDate.slice(0, 7) < today.slice(0, 7)

export const expiresWithin = (expiryDate: string | undefined, today: string, months: number): boolean => {
  if (!expiryDate || isExpired(expiryDate, today)) return false
  const cutoff = new Date(`${today.slice(0, 7)}-01T12:00:00Z`)
  cutoff.setUTCMonth(cutoff.getUTCMonth() + months)
  return expiryDate.slice(0, 7) <= cutoff.toISOString().slice(0, 7)
}

const batchesOf = (batches: Batch[], productId: string): Batch[] => batches.filter((batch) => batch.productId === productId)

export const productAvailable = (data: StockData, productId: string, today: string): number =>
  batchesOf(data.batches, productId).reduce((total, batch) => {
    const remaining = batchRemaining(data.stockMovements, batch.id)
    return isExpired(batch.expiryDate, today) ? total : total + remaining
  }, 0)

export const productEarliestExpiry = (batches: Batch[], productId: string): string | undefined =>
  batchesOf(batches, productId)
    .map((batch) => batch.expiryDate)
    .filter((expiry): expiry is string => expiry !== undefined)
    .toSorted()[0]

export type StockLevel = 'out' | 'low' | 'ok'

export const stockLevel = (available: number, minimumStock: number): StockLevel => {
  if (available <= 0) return 'out'
  if (available <= minimumStock) return 'low'
  return 'ok'
}

export const stockValueMinor = (data: StockData): number =>
  data.batches.reduce((total, batch) => {
    const remaining = batchRemaining(data.stockMovements, batch.id)
    return remaining > 0 ? total + remaining * batch.unitCostMinor : total
  }, 0)

export const attentionBatches = (data: StockData, today: string, months = 3): { batch: Batch; remaining: number; expired: boolean }[] =>
  data.batches
    .map((batch) => ({ batch, remaining: batchRemaining(data.stockMovements, batch.id), expired: isExpired(batch.expiryDate, today) }))
    .filter(({ batch, remaining, expired }) => remaining > 0 && (expired || expiresWithin(batch.expiryDate, today, months)))
    .toSorted((a, b) => (a.batch.expiryDate ?? '').localeCompare(b.batch.expiryDate ?? ''))

interface BatchAllocation {
  batchId: string
  quantity: number
}

export interface Allocation {
  allocations: BatchAllocation[]
  available: number
  shortfall: number
}

export const allocateFromLedger = (batches: Batch[], ledger: StockLedger, productId: string, quantity: number, today: string): Allocation => {
  const candidates = batchesOf(batches, productId)
    .map((batch) => ({ batch, remaining: ledger.byBatch.get(batch.id) ?? 0 }))
    .filter(({ batch, remaining }) => remaining > 0 && !isExpired(batch.expiryDate, today))
    .toSorted((a, b) => (a.batch.expiryDate ?? '9999-12').localeCompare(b.batch.expiryDate ?? '9999-12'))
  const available = candidates.reduce((total, row) => total + row.remaining, 0)
  let left = quantity
  const allocations: BatchAllocation[] = []
  for (const { batch, remaining } of candidates) {
    if (left <= 0) break
    const take = Math.min(left, remaining)
    allocations.push({ batchId: batch.id, quantity: take })
    left -= take
  }
  return { allocations, available, shortfall: Math.max(0, left) }
}

export const allocateStock = (data: StockData, productId: string, quantity: number, today: string): Allocation =>
  allocateFromLedger(data.batches, stockLedger(data.stockMovements), productId, quantity, today)
