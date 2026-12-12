import type { Batch, StockMovement } from './pharmacy-document'

/** The two collections every stock calculation needs, from either document. */
interface StockData {
  batches: Batch[]
  stockMovements: StockMovement[]
}

/**
 * Pure pharmacy stock maths. A batch's quantity is the sum of its stock
 * movements; nothing stores an editable balance. The reducer uses these to
 * enforce invariants and the UI uses the same functions to display them, so
 * the counter and the screen can never disagree.
 *
 * Expiry comparisons take `today` (`YYYY-MM-DD`) explicitly: a "today" read
 * inside the function would make tests and late-night months non-deterministic.
 *
 * The ledger index (`stockLedger`) is what keeps this affordable: one pass
 * over the movements turns every `batchRemaining` question into a map lookup,
 * instead of a full scan per batch per render. It is cached on the movements
 * array's identity, which changes exactly when the reducer replaces the
 * ledger — the one contract is that a shared movements array is never
 * mutated in place (the reducer is append-only-by-replacement); the
 * transaction paths apply their in-flight movements through `ledgerWith`
 * rather than mutating a copy.
 */

/** Remaining quantity per batch and per product, from one pass over the ledger. */
export interface StockLedger {
  /** Batch id → remaining quantity (the sum of its stock movements). */
  byBatch: Map<string, number>
  /** Product id → remaining quantity across all its batches. */
  byProduct: Map<string, number>
}

const ledgerCache = new WeakMap<StockMovement[], StockLedger>()

/** The ledger index for `movements` — cached per array, shared by every
 * caller between reducer changes. O(1) per call after the first. */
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

/** A ledger index with `movements` applied on top of `base`. Neither map is
 * mutated: this is how a transaction sees the stock its own earlier lines
 * have already consumed. */
export const ledgerWith = (base: StockLedger, movements: StockMovement[]): StockLedger => {
  const byBatch = new Map(base.byBatch)
  const byProduct = new Map(base.byProduct)
  for (const movement of movements) {
    byBatch.set(movement.batchId, (byBatch.get(movement.batchId) ?? 0) + movement.quantityDelta)
    byProduct.set(movement.productId, (byProduct.get(movement.productId) ?? 0) + movement.quantityDelta)
  }
  return { byBatch, byProduct }
}

/** Batch quantity from the ledger. */
export const batchRemaining = (movements: StockMovement[], batchId: string): number =>
  stockLedger(movements).byBatch.get(batchId) ?? 0

/** Product quantity from the ledger, across every batch. */
export const productOnHand = (movements: StockMovement[], productId: string): number =>
  stockLedger(movements).byProduct.get(productId) ?? 0

/** A batch expires after the last day of its expiry month. */
export const isExpired = (expiryDate: string | undefined, today: string): boolean =>
  expiryDate !== undefined && expiryDate.slice(0, 7) < today.slice(0, 7)

/** Expires within `months` calendar months of today (and has not expired). */
export const expiresWithin = (expiryDate: string | undefined, today: string, months: number): boolean => {
  if (!expiryDate || isExpired(expiryDate, today)) return false
  const cutoff = new Date(`${today.slice(0, 7)}-01T12:00:00Z`)
  cutoff.setUTCMonth(cutoff.getUTCMonth() + months)
  return expiryDate.slice(0, 7) <= cutoff.toISOString().slice(0, 7)
}

const batchesOf = (batches: Batch[], productId: string): Batch[] => batches.filter((batch) => batch.productId === productId)

/** Available quantity: remaining stock in batches that have not expired. */
export const productAvailable = (data: StockData, productId: string, today: string): number =>
  batchesOf(data.batches, productId).reduce((total, batch) => {
    const remaining = batchRemaining(data.stockMovements, batch.id)
    return isExpired(batch.expiryDate, today) ? total : total + remaining
  }, 0)

/** Earliest expiry month across a product's batches, if any batch expires. */
export const productEarliestExpiry = (batches: Batch[], productId: string): string | undefined =>
  batchesOf(batches, productId)
    .map((batch) => batch.expiryDate)
    .filter((expiry): expiry is string => expiry !== undefined)
    .toSorted()[0]

export type StockLevel = 'out' | 'low' | 'ok'

/** Presentation-level stock state; `minimumStock` is the configured threshold. */
export const stockLevel = (available: number, minimumStock: number): StockLevel => {
  if (available <= 0) return 'out'
  if (available <= minimumStock) return 'low'
  return 'ok'
}

/** Value of remaining stock at batch cost, in integer minor units. */
export const stockValueMinor = (data: StockData): number =>
  data.batches.reduce((total, batch) => {
    const remaining = batchRemaining(data.stockMovements, batch.id)
    return remaining > 0 ? total + remaining * batch.unitCostMinor : total
  }, 0)

/** Batches that expired or are about to, soonest first. */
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
  /** Quantity that could not be allocated. */
  shortfall: number
}

/**
 * First-expiry-first-out allocation from non-expired batches. The reducer and
 * the POS both call this, so what the screen offers is exactly what the ledger
 * will allow. `allocateStock` reads the stored ledger; a transaction mid-way
 * through its own movements passes its working index to `allocateFromLedger`.
 */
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
