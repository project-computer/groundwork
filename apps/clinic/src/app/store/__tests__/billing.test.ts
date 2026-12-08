import { describe, expect, it } from 'vitest'
import { batchRemaining } from '@/shared/domain/pharmacy'
import { createEmptyClinicState, newVisit, type ClinicState } from '@/shared/domain/types'
import { initialSession, reducer, type Store } from '../store'

/**
 * Counter, dispensing, billing and refunds. The rules pinned here are the
 * ones that keep money and stock honest: a sale consumes stock once, a
 * dispensing is billed once, and a refund never rewrites or deletes the sale.
 */

const baseStore = (data?: Partial<ClinicState>): Store => ({
  data: { ...createEmptyClinicState(), ...data },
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

const receive = (store: Store, invoiceNumber: string, batchNumber: string, expiryDate: string, quantity: number, unitCostMinor = 10000): Store =>
  reducer(store, {
    type: 'purchaseReceive',
    supplierId: store.data.suppliers[0].id,
    invoiceNumber,
    receivedAt: '2026-12-07T10:00:00.000Z',
    lines: [{ productId: store.data.products[0].id, batchNumber, expiryDate, quantity, unitCostMinor }],
  })

/** A supplier, one product and one received batch of 100. */
const withStock = () => {
  const supplied = reducer(baseStore(), { type: 'supplierCreate', supplier: { name: 'Vet Supply Co' } })
  const catalogued = reducer(supplied, { type: 'productCreate', product: productDraft })
  return receive(catalogued, 'INV-001', 'A001', '2099-12', 100)
}

const withPatient = () => {
  const registered = reducer(withStock(), { type: 'ownerCreate', owner: { id: 'o-1', name: 'Kanya', phone: '0810000000' } })
  return reducer(registered, { type: 'patientCreate', ownerId: 'o-1', patient: { id: 'p-1', name: 'Moo Daeng', species: 'Dog', breed: '', sex: 'Male', birthDate: '' } })
}

/** A visit with one RX row prescribed as 10 units. */
const withRxVisit = () => {
  const store = withPatient()
  const visit = newVisit('v-1', store.data.patients[0].id, '2026-12-08T09:00:00.000Z')
  visit.rx.items = [{ id: 'rx-1', medication: 'Amoxicillin 50 mg', dose: '1 tablet', route: 'PO', frequency: 'BID', duration: '5 days', quantity: '10 tablets' }]
  return reducer(store, { type: 'visitStart', visit })
}

const sell = (store: Store, quantity = 3, discountMinor = 0, amountMinor?: number): Store =>
  reducer(store, {
    type: 'saleComplete',
    kind: 'retail',
    lines: [{ productId: store.data.products[0].id, description: 'Amoxicillin 50 mg', quantity, unitPriceMinor: 18000 }],
    discountMinor,
    payment: { method: 'cash', amountMinor },
  })

const hold = (store: Store): Store =>
  reducer(store, {
    type: 'saleHold',
    kind: 'retail',
    lines: [{ productId: store.data.products[0].id, description: 'Amoxicillin 50 mg', quantity: 3, unitPriceMinor: 18000 }],
    discountMinor: 0,
  })

describe('retail sale', () => {
  it('records the payment and consumes the batch in one transition', () => {
    const sold = sell(withStock())
    const sale = sold.data.sales[0]
    expect(sale.status).toBe('paid')
    expect(sale.totalMinor).toBe(54000)
    expect(sale.payments[0]).toMatchObject({ method: 'cash', amountMinor: 54000, status: 'confirmed' })
    expect(batchRemaining(sold.data.stockMovements, sold.data.batches[0].id)).toBe(97)
    expect(sold.data.audit[0].action).toBe('sale.complete')
  })

  it('refuses to sell more than is available, and records no sale', () => {
    const attempted = sell(withStock(), 101)
    expect(attempted.data.sales).toHaveLength(0)
    expect(attempted.session.lastRejection).toMatchObject({ code: 'stock.insufficient' })
  })

  it('allocates first-expiry-first-out', () => {
    const store = receive(withStock(), 'INV-002', 'B002', '2098-01', 5)
    const earlier = store.data.batches.find((batch) => batch.batchNumber === 'B002')!
    const later = store.data.batches.find((batch) => batch.batchNumber === 'A001')!
    const sold = sell(store, 10)
    expect(sold.data.sales[0].lines.map((line) => line.batchId)).toEqual([earlier.id, later.id])
    expect(batchRemaining(sold.data.stockMovements, earlier.id)).toBe(0)
    expect(batchRemaining(sold.data.stockMovements, later.id)).toBe(95)
  })

  it('never allocates from an expired batch', () => {
    const store = withStock()
    const expired: ClinicState = {
      ...store.data,
      batches: [{ ...store.data.batches[0], expiryDate: '2020-01' }],
    }
    const attempted = sell({ data: expired, session: { ...initialSession } })
    expect(attempted.session.lastRejection).toMatchObject({ code: 'stock.insufficient' })
  })

  it('refuses a discount above the subtotal and a payment that does not match', () => {
    expect(sell(withStock(), 3, 54001).session.lastRejection).toMatchObject({ code: 'sale.invalid_discount' })
    expect(sell(withStock(), 3, 0, 100).session.lastRejection).toMatchObject({ code: 'payment.amount_mismatch' })
  })
})

describe('held bills', () => {
  it('reserves no stock until the bill is settled', () => {
    const held = hold(withStock())
    expect(held.data.sales[0].status).toBe('open')
    expect(held.data.stockMovements).toHaveLength(1)

    const settled = reducer(held, { type: 'saleSettle', saleId: held.data.sales[0].id, payment: { method: 'cash' } })
    expect(settled.data.sales[0].status).toBe('paid')
    expect(batchRemaining(settled.data.stockMovements, settled.data.batches[0].id)).toBe(97)
  })

  it('can be voided while open but not after payment', () => {
    const held = hold(withStock())
    const voided = reducer(held, { type: 'saleCancel', saleId: held.data.sales[0].id, reason: 'Customer left' })
    expect(voided.data.sales[0].status).toBe('voided')

    const paid = sell(withStock())
    const refused = reducer(paid, { type: 'saleCancel', saleId: paid.data.sales[0].id, reason: 'Too late' })
    expect(refused.session.lastRejection).toMatchObject({ code: 'sale.not_open' })
  })
})

const dispense = (store: Store, bill: boolean): Store =>
  reducer(store, {
    type: 'dispenseVisit',
    visitId: 'v-1',
    lines: [{ productId: store.data.products[0].id, quantity: 2, prescriptionItemId: 'rx-1' }],
    bill,
  })

describe('dispensing', () => {
  it('moves stock once and bills without moving it again', () => {
    const store = withRxVisit()
    const before = store.data.stockMovements.length
    const dispensed = dispense(store, true)
    const dispensing = dispensed.data.dispensings[0]
    const sale = dispensed.data.sales[0]

    expect(dispensing.lines[0]).toMatchObject({ prescriptionItemId: 'rx-1', quantity: 2 })
    expect(dispensed.data.stockMovements.length).toBe(before + 1)
    expect(sale.status).toBe('open')
    expect(sale.lines[0]).toMatchObject({ sourceType: 'dispensing', sourceId: dispensing.id })

    // Settling the clinical bill records money only: the stock left at dispensing.
    const settled = reducer(dispensed, { type: 'saleSettle', saleId: sale.id, payment: { method: 'cash' } })
    expect(settled.data.sales[0].status).toBe('paid')
    expect(settled.data.stockMovements.length).toBe(before + 1)
  })

  it('bills an unbilled dispensing exactly once', () => {
    const dispensed = dispense(withRxVisit(), false)
    const dispensingId = dispensed.data.dispensings[0].id
    const billed = reducer(dispensed, { type: 'dispensingBill', dispensingId })
    expect(billed.data.sales).toHaveLength(1)
    expect(billed.data.dispensings[0].saleId).toBe(billed.data.sales[0].id)

    const again = reducer(billed, { type: 'dispensingBill', dispensingId })
    expect(again.data.sales).toHaveLength(1)
    expect(again.session.lastRejection).toMatchObject({ code: 'dispensing.already_billed' })
  })

  it('refuses to dispense more than the available stock', () => {
    const store = withRxVisit()
    const attempted = reducer(store, { type: 'dispenseVisit', visitId: 'v-1', lines: [{ productId: store.data.products[0].id, quantity: 101 }], bill: false })
    expect(attempted.data.dispensings).toHaveLength(0)
    expect(attempted.session.lastRejection).toMatchObject({ code: 'stock.insufficient' })
  })
})

/** A clinic with a sync server configured, in the given connection state. */
const configured = (syncStatus: 'offline' | 'synced') => {
  const store = withStock()
  return { ...store, session: { ...store.session, syncConfig: { url: 'https://sync.test', deviceName: 'Front desk' }, syncStatus } }
}

describe('payment methods', () => {
  it('refuses a payment with a method turned off in Settings', () => {
    const store = reducer(withStock(), { type: 'clinicUpdate', patch: { paymentMethods: ['card'] } })
    const attempted = sell(store)
    expect(attempted.data.sales).toHaveLength(0)
    expect(attempted.session.lastRejection).toMatchObject({ code: 'payment.method_disabled' })
  })

  it('never lets every method be turned off', () => {
    const next = reducer(withStock(), { type: 'clinicUpdate', patch: { paymentMethods: [] } })
    expect(next.data.clinic.paymentMethods).toBeUndefined()
    expect(next.session.lastRejection).toMatchObject({ code: 'payment.methods_empty' })
  })
})

describe('online validation once sync is configured', () => {
  it('refuses to finalize a stock change offline but still holds a draft', () => {
    const offline = configured('offline')
    const attempted = sell(offline)
    expect(attempted.data.sales).toHaveLength(0)
    expect(attempted.session.lastRejection).toMatchObject({ code: 'sync.offline' })

    // A held bill reserves nothing, so it is safe to prepare offline.
    const held = hold(offline)
    expect(held.data.sales).toHaveLength(1)
    expect(held.data.sales[0].status).toBe('open')
  })

  it('allows finalizing when the device is in step with the server', () => {
    expect(sell(configured('synced')).data.sales).toHaveLength(1)
  })

  it('does not gate a single-device clinic that has no sync server', () => {
    expect(sell(withStock()).data.sales).toHaveLength(1)
  })
})

describe('prescription-only products', () => {
  it('are refused at the counter but can be dispensed', () => {
    const store = withRxVisit()
    const flagged = reducer(store, { type: 'productUpdate', id: store.data.products[0].id, patch: { requiresPrescription: true } })

    const attempted = sell(flagged, 1)
    expect(attempted.data.sales).toHaveLength(0)
    expect(attempted.session.lastRejection).toMatchObject({ code: 'product.prescription_required' })

    const dispensed = reducer(flagged, { type: 'dispenseVisit', visitId: 'v-1', lines: [{ productId: flagged.data.products[0].id, quantity: 1 }], bill: false })
    expect(dispensed.data.dispensings).toHaveLength(1)
  })
})

describe('refunds', () => {
  it('keeps the original sale and records the refund', () => {
    const sold = sell(withStock())
    const sale = sold.data.sales[0]
    const refunded = reducer(sold, { type: 'saleRefund', saleId: sale.id, amountMinor: 10000, reason: 'Customer changed their mind', restock: false })

    expect(refunded.data.refunds).toHaveLength(1)
    expect(refunded.data.sales).toHaveLength(1)
    expect(refunded.data.sales[0]).toEqual(sale)
    expect(refunded.data.audit[0].action).toBe('sale.refund')
  })

  it('returns stock only on one full refund of the whole sale', () => {
    const sold = sell(withStock())
    const sale = sold.data.sales[0]
    const batchId = sold.data.batches[0].id

    const partial = reducer(sold, { type: 'saleRefund', saleId: sale.id, amountMinor: 10000, reason: 'Partial', restock: false })
    const afterPartial = reducer(partial, { type: 'saleRefund', saleId: sale.id, amountMinor: sale.totalMinor - 10000, reason: 'Rest', restock: true })
    expect(afterPartial.data.refunds).toHaveLength(1)
    expect(afterPartial.session.lastRejection).toMatchObject({ code: 'refund.restock_full_only' })

    const full = reducer(sold, { type: 'saleRefund', saleId: sale.id, amountMinor: sale.totalMinor, reason: 'Returned items', restock: true })
    expect(full.data.refunds).toHaveLength(1)
    expect(batchRemaining(full.data.stockMovements, batchId)).toBe(100)
  })

  it('refuses an amount above what remains and an empty reason', () => {
    const sold = sell(withStock())
    const sale = sold.data.sales[0]
    expect(reducer(sold, { type: 'saleRefund', saleId: sale.id, amountMinor: sale.totalMinor + 1, reason: 'x', restock: false }).session.lastRejection).toMatchObject({ code: 'refund.invalid_amount' })
    expect(reducer(sold, { type: 'saleRefund', saleId: sale.id, amountMinor: 1000, reason: '  ', restock: false }).session.lastRejection).toMatchObject({ code: 'refund.reason_required' })
  })

  it('refuses to refund an unpaid bill', () => {
    const held = hold(withStock())
    const refunded = reducer(held, { type: 'saleRefund', saleId: held.data.sales[0].id, amountMinor: 1000, reason: 'x', restock: false })
    expect(refunded.session.lastRejection).toMatchObject({ code: 'refund.sale_not_paid' })
  })
})
