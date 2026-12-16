import { describe, expect, it } from 'vitest'
import { batchRemaining, productAvailable, productOnHand, stockValueMinor } from '@/shared/domain/pharmacy'
import { createEmptyPharmacyState, type PharmacyState } from '@/shared/domain/pharmacy-document'
import { todayKey } from '@/shared/lib/format'
import { initialPharmacySession as initialSession, pharmacyReducer as reducer, type PharmacyStore as Store } from '../pharmacy-store'

/**
 * Pharmacy reducer tests: the stock ledger is append-only, batches merge per
 * lot, supplier invoices never receive twice, and a manual adjustment can
 * never take a batch below zero.
 */

const baseStore = (data?: Partial<PharmacyState>): Store => ({
  data: { ...createEmptyPharmacyState(), ...data },
  session: { ...initialSession },
})

const productDraft = {
  name: 'Amoxicillin 50 mg',
  sku: 'AMOX-50',
  category: 'medicine' as const,
  type: 'medicine' as const,
  regulatory: 'veterinary_medicine' as const,
  unit: 'box',
  purchasePriceMinor: 12000,
  sellingPriceMinor: 18000,
  trackBatches: true,
  trackExpiry: true,
  minimumStock: 5,
}

const withProduct = () => reducer(baseStore(), { type: 'productCreate', product: productDraft })

const withSupplier = () => reducer(baseStore(), { type: 'supplierCreate', supplier: { name: 'Vet Supply Co' } })

const withStock = () => {
  const store = withSupplier()
  const product = reducer(store, { type: 'productCreate', product: productDraft })
  return reducer(product, {
    type: 'purchaseReceive',
    supplierId: product.data.suppliers[0].id,
    invoiceNumber: 'INV-001',
    receivedAt: '2026-12-07T10:00:00.000Z',
    lines: [{ productId: product.data.products[0].id, batchNumber: 'A001', expiryDate: '2099-12', quantity: 100, unitCostMinor: 10000 }],
  })
}

describe('restore', () => {
  it('replaces the pharmacy document, audits the restore and marks it sync-dirty', () => {
    const restored = withStock()
    const next = reducer(baseStore(), { type: 'restore', data: restored.data })
    expect(next.data.products.map((product) => product.sku)).toEqual(['AMOX-50'])
    expect(next.data.batches).toHaveLength(1)
    expect(next.data.audit[0].action).toBe('data.restore')
    expect(next.data.audit[0].entityType).toBe('pharmacy')
    expect(next.data.audit[0].summary).toContain('1 products')
    expect(next.session.syncDirty).toBe(true)
  })
})

describe('productCreate', () => {
  it('adds a versioned product and audits it', () => {
    const store = withProduct()
    expect(store.data.products[0]).toMatchObject({ name: 'Amoxicillin 50 mg', sku: 'AMOX-50', version: 1 })
    expect(store.data.audit[0].action).toBe('product.create')
  })

  it('rejects a duplicate SKU case-insensitively', () => {
    const store = reducer(withProduct(), { type: 'productCreate', product: { ...productDraft, name: 'Other', sku: 'amox-50' } })
    expect(store.data.products).toHaveLength(1)
    expect(store.session.lastRejection).toMatchObject({ code: 'product.duplicate_sku' })
  })

  it('rejects negative prices', () => {
    const store = reducer(baseStore(), { type: 'productCreate', product: { ...productDraft, sellingPriceMinor: -1 } })
    expect(store.data.products).toHaveLength(0)
    expect(store.session.lastRejection).toMatchObject({ code: 'product.invalid_price' })
  })
})

describe('supplierCreate', () => {
  it('rejects a duplicate supplier name', () => {
    const store = reducer(withSupplier(), { type: 'supplierCreate', supplier: { name: 'vet supply co' } })
    expect(store.data.suppliers).toHaveLength(1)
    expect(store.session.lastRejection).toMatchObject({ code: 'supplier.duplicate_name' })
  })
})

describe('purchaseReceive', () => {
  it('creates the purchase, batch and ledger movement together', () => {
    const store = withStock()
    const batch = store.data.batches[0]
    expect(store.data.purchases).toHaveLength(1)
    expect(store.data.purchases[0].lines).toHaveLength(1)
    expect(store.data.stockMovements).toHaveLength(1)
    expect(batchRemaining(store.data.stockMovements, batch.id)).toBe(100)
    expect(productOnHand(store.data.stockMovements, batch.productId)).toBe(100)
    expect(productAvailable(store.data, batch.productId, todayKey())).toBe(100)
    expect(store.data.audit[0].action).toBe('purchase.receive')
  })

  it('merges a repeated lot into one batch with weighted cost', () => {
    const first = withStock()
    const product = first.data.products[0]
    const second = reducer(first, {
      type: 'purchaseReceive',
      supplierId: first.data.suppliers[0].id,
      invoiceNumber: 'INV-002',
      receivedAt: '2026-12-08T10:00:00.000Z',
      lines: [{ productId: product.id, batchNumber: 'A001', expiryDate: '2099-12', quantity: 50, unitCostMinor: 20000 }],
    })
    expect(second.data.batches).toHaveLength(1)
    expect(second.data.stockMovements).toHaveLength(2)
    expect(batchRemaining(second.data.stockMovements, second.data.batches[0].id)).toBe(150)
    // (100 × 10,000 + 50 × 20,000) / 150 = 13,333.33 → 13,333
    expect(second.data.batches[0].unitCostMinor).toBe(13333)
    expect(stockValueMinor(second.data)).toBe(150 * 13333)
  })

  it('rejects the same supplier invoice twice', () => {
    const first = withStock()
    const duplicate = reducer(first, {
      type: 'purchaseReceive',
      supplierId: first.data.suppliers[0].id,
      invoiceNumber: 'inv-001',
      lines: [{ productId: first.data.products[0].id, batchNumber: 'A002', expiryDate: '2099-12', quantity: 10, unitCostMinor: 10000 }],
    })
    expect(duplicate.data.purchases).toHaveLength(1)
    expect(duplicate.data.stockMovements).toHaveLength(1)
    expect(duplicate.session.lastRejection).toMatchObject({ code: 'purchase.duplicate_invoice' })
  })

  it('rejects a conflicting expiry for an existing lot', () => {
    const first = withStock()
    const conflict = reducer(first, {
      type: 'purchaseReceive',
      supplierId: first.data.suppliers[0].id,
      invoiceNumber: 'INV-003',
      lines: [{ productId: first.data.products[0].id, batchNumber: 'A001', expiryDate: '2098-01', quantity: 10, unitCostMinor: 10000 }],
    })
    expect(conflict.data.purchases).toHaveLength(1)
    expect(conflict.session.lastRejection).toMatchObject({ code: 'batch.expiry_conflict' })
  })

  it('requires expiry when the product tracks it and refuses an expired month', () => {
    const store = withStock()
    const missing = reducer(store, {
      type: 'purchaseReceive',
      supplierId: store.data.suppliers[0].id,
      invoiceNumber: 'INV-004',
      lines: [{ productId: store.data.products[0].id, batchNumber: 'B001', quantity: 10, unitCostMinor: 10000 }],
    })
    expect(missing.session.lastRejection).toMatchObject({ code: 'batch.expiry_required' })

    const expired = reducer(store, {
      type: 'purchaseReceive',
      supplierId: store.data.suppliers[0].id,
      invoiceNumber: 'INV-005',
      lines: [{ productId: store.data.products[0].id, batchNumber: 'B002', expiryDate: '2020-01', quantity: 10, unitCostMinor: 10000 }],
    })
    expect(expired.session.lastRejection).toMatchObject({ code: 'batch.expired' })
  })

  it('rejects an unknown supplier and empty lines', () => {
    const store = withStock()
    expect(reducer(store, { type: 'purchaseReceive', supplierId: 'ghost', invoiceNumber: 'X', lines: [] }).session.lastRejection).toMatchObject({ code: 'supplier.not_found' })
    expect(
      reducer(store, { type: 'purchaseReceive', supplierId: store.data.suppliers[0].id, invoiceNumber: 'X', lines: [] }).session.lastRejection,
    ).toMatchObject({ code: 'purchase.empty' })
  })
})

describe('stockAdjust', () => {
  it('requires a reason and records the movement when valid', () => {
    const store = withStock()
    const batchId = store.data.batches[0].id
    const noReason = reducer(store, { type: 'stockAdjust', batchId, kind: 'damaged', quantityDelta: -10, reason: '   ' })
    expect(noReason.session.lastRejection).toMatchObject({ code: 'stock.reason_required' })

    const adjusted = reducer(store, { type: 'stockAdjust', batchId, kind: 'damaged', quantityDelta: -10, reason: 'Broken bottles' })
    expect(batchRemaining(adjusted.data.stockMovements, batchId)).toBe(90)
    expect(adjusted.data.stockMovements[0].reason).toBe('Broken bottles')
    expect(adjusted.data.audit[0].action).toBe('stock.adjust')
  })

  it('refuses to take a batch below zero', () => {
    const store = withStock()
    const batchId = store.data.batches[0].id
    const over = reducer(store, { type: 'stockAdjust', batchId, kind: 'expired', quantityDelta: -101, reason: 'Expired' })
    expect(over.data.stockMovements).toHaveLength(1)
    expect(over.session.lastRejection).toMatchObject({ code: 'stock.insufficient' })
  })

  it('accepts a positive count correction', () => {
    const store = withStock()
    const batchId = store.data.batches[0].id
    const counted = reducer(store, { type: 'stockAdjust', batchId, kind: 'stock_count', quantityDelta: 7, reason: 'Found unopened boxes' })
    expect(batchRemaining(counted.data.stockMovements, batchId)).toBe(107)
  })
})

const withPrescription = () => {
    const store = withStock()
    const productId = store.data.products[0].id
    const prescribed = reducer(store, {
      type: 'prescriptionCreate',
      prescription: {
        patientName: 'Moo Daeng',
        lines: [{ medication: 'Amoxicillin 50 mg', dose: '1 tab', route: 'oral', frequency: 'BID', duration: '5 days', quantity: '10' }],
      },
    })
  return { store: prescribed, productId, lineId: prescribed.data.prescriptions[0].lines[0].id, prescriptionId: prescribed.data.prescriptions[0].id }
}

describe('dispensePrescription quantity limits (BUG-07)', () => {
  it('refuses to dispense more than prescribed and leaves stock untouched', () => {
    const { store, productId, lineId, prescriptionId } = withPrescription()
    const next = reducer(store, { type: 'dispensePrescription', prescriptionId, bill: false, lines: [{ productId, quantity: 99, prescriptionLineId: lineId }] })
    expect(next.session.lastRejection).toMatchObject({ code: 'prescription.over_dispense' })
    expect(next.data.dispensings).toHaveLength(0)
    expect(next.data.stockMovements.filter((m) => m.type === 'clinical_dispensing')).toHaveLength(0)
  })

  it('refuses an unknown prescription line', () => {
    const { store, productId, prescriptionId } = withPrescription()
    const next = reducer(store, { type: 'dispensePrescription', prescriptionId, bill: false, lines: [{ productId, quantity: 1, prescriptionLineId: 'nope' }] })
    expect(next.session.lastRejection).toMatchObject({ code: 'prescription.line_not_found' })
    expect(next.data.dispensings).toHaveLength(0)
  })

  it('counts earlier dispensings against the prescribed quantity', () => {
    const { store, productId, lineId, prescriptionId } = withPrescription()
    const first = reducer(store, { type: 'dispensePrescription', prescriptionId, bill: false, lines: [{ productId, quantity: 6, prescriptionLineId: lineId }] })
    expect(first.session.lastRejection).toBeUndefined()
    const tooMuch = reducer(first, { type: 'dispensePrescription', prescriptionId, bill: false, lines: [{ productId, quantity: 5, prescriptionLineId: lineId }] })
    expect(tooMuch.session.lastRejection).toMatchObject({ code: 'prescription.over_dispense' })
    const exact = reducer(first, { type: 'dispensePrescription', prescriptionId, bill: false, lines: [{ productId, quantity: 4, prescriptionLineId: lineId }] })
    expect(exact.session.lastRejection).toBeUndefined()
    expect(exact.data.dispensings).toHaveLength(2)
  })
})

describe('expiry selectors', () => {
  it('keeps expired stock on hand but out of available stock', () => {
    const store = withStock()
    const product = store.data.products[0]
    const data: PharmacyState = {
      ...store.data,
      batches: [{ id: 'old', productId: product.id, batchNumber: 'OLD', expiryDate: '2020-01', receivedAt: '2020-01-01T00:00:00.000Z', unitCostMinor: 100, version: 1 }],
      stockMovements: [{ id: 'm-old', productId: product.id, batchId: 'old', type: 'purchase_received', quantityDelta: 5, occurredAt: '2020-01-01T00:00:00.000Z', sourceType: 'purchase', sourceId: 'p', version: 1 }],
    }
    expect(productOnHand(data.stockMovements, product.id)).toBe(5)
    expect(productAvailable(data, product.id, todayKey())).toBe(0)
  })
})
