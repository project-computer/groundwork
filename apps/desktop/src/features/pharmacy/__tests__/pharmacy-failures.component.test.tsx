import '@/shared/styles/index.css'
import { afterEach, expect, it } from 'vitest'
import { cleanup, render } from 'vitest-browser-react'
import { page } from 'vitest/browser'
import { App } from '@/app/App'
import { createEmptyPharmacyState, type PharmacyState } from '@/shared/domain/pharmacy-document'
import { seedDocument as persistDocument } from '@/test/document'
import { clearPharmacyDocument, seedPharmacyDocument } from '@/test/pharmacy-document'

/**
 * Refused pharmacy actions must be visible and must not destroy the work
 * in progress (BUG-04): the refund dialog stays open on an empty reason,
 * a refused charge keeps the cart, a duplicate invoice keeps its lines,
 * and a refused dispense keeps its drafts. The dispensing quantity clamp
 * (BUG-07 UI part), the reports "Today" window (BUG-13 reports part) and
 * the receipt identity fallback (BUG-22) ride along on the same seed.
 */

const product = (overrides: Record<string, unknown> = {}) => ({
  id: 'pr-1',
  name: 'Amoxicillin 50 mg',
  sku: 'AMOX-50',
  category: 'medicine',
  type: 'medicine',
  regulatory: 'veterinary_medicine',
  unit: 'box',
  purchasePriceMinor: 12000,
  sellingPriceMinor: 18000,
  trackBatches: true,
  trackExpiry: true,
  minimumStock: 5,
  version: 1,
  ...overrides,
})

const seedShell = () =>
  persistDocument({
    clinic: { id: 'c-1', name: 'Consistency Clinic', timezone: 'Asia/Bangkok', currency: 'THB', setupComplete: true },
    owners: [],
    patients: [],
    appointments: [],
    visits: [],
    attachments: [],
    audit: [],
  })

const seed = async (overrides: Partial<PharmacyState> = {}) => {
  await seedShell()
  await seedPharmacyDocument({ ...createEmptyPharmacyState(), ...overrides })
}

const batchAndMovements = (quantity: number) => ({
  batches: [
    { id: 'b-1', productId: 'pr-1', batchNumber: 'A001', expiryDate: '2027-02', receivedAt: '2026-12-01T10:00:00Z', unitCostMinor: 10000, version: 1 },
  ],
  stockMovements: [
    { id: 'm-1', productId: 'pr-1', batchId: 'b-1', type: 'purchase_received', quantityDelta: quantity, occurredAt: '2026-12-01T10:00:00Z', sourceType: 'purchase', sourceId: 'pu-1', version: 1 },
  ],
})

const paidSale = (overrides: Record<string, unknown> = {}) => ({
  id: 'sale-1',
  number: 'SL-2026-0001',
  kind: 'retail',
  lines: [
    { id: 'line-1', productId: 'pr-1', batchId: 'b-1', description: 'Amoxicillin 50 mg', quantity: 1, unitPriceMinor: 18000, sourceType: 'manual' },
  ],
  discountMinor: 0,
  totalMinor: 18000,
  status: 'paid',
  payments: [{ id: 'pay-1', method: 'cash', amountMinor: 18000, paidAt: '2026-12-01T10:00:00Z', status: 'confirmed' }],
  createdAt: '2026-12-01T10:00:00Z',
  closedAt: '2026-12-01T10:00:00Z',
  version: 1,
  ...overrides,
})

const openPharmacy = async () => {
  await page.viewport(1280, 900)
  await render(<App />)
  await new Promise((resolve) => setTimeout(resolve, 50))
  await page.getByRole('button', { name: 'Pharmacy', exact: true }).click()
  await new Promise((resolve) => setTimeout(resolve, 50))
}

const openTab = async (name: string) => {
  await page.getByRole('tab', { name }).click()
  await new Promise((resolve) => setTimeout(resolve, 50))
}

const openSale = async () => {
  await page.getByRole('button', { name: 'Sales history' }).click()
  await page.getByRole('row').filter({ hasText: 'SL-2026-0001' }).click()
  await expect.poll(() => document.querySelector('.receipt-head strong')?.textContent ?? '').not.toBe('')
}

afterEach(async () => {
  cleanup()
  localStorage.clear()
  await clearPharmacyDocument()
})

it('keeps the refund dialog open with the reason message when the reason is empty', async () => {
  await seed({ products: [product()], ...batchAndMovements(100), sales: [paidSale()] })
  await openPharmacy()
  await openTab('POS')
  await openSale()

  await page.getByRole('button', { name: 'Refund' }).click()
  await page.getByLabelText('Refund amount').fill('50.00')
  await page.getByRole('button', { name: 'Record refund' }).click()

  // The dialog is still open, explains the refusal, and keeps the amount.
  await expect.poll(() => document.body.textContent ?? '').toContain('Give a reason for the refund.')
  expect((document.querySelector('#refund-reason') as HTMLInputElement | null)?.value).toBe('')
  expect((document.querySelector('#refund-amount') as HTMLInputElement | null)?.value).toBe('50.00')

  // Typing the reason and resubmitting is accepted and closes the dialog.
  await page.getByLabelText('Reason').fill('Damaged box')
  await page.getByRole('button', { name: 'Record refund' }).click()
  await expect.poll(() => document.querySelector('#refund-reason')).toBeNull()
})

it('keeps the POS cart when the charge is refused', async () => {
  // A product whose name was blanked (import/sync) can be added, but the
  // reducer refuses the sale line without a description.
  await seed({ products: [product({ name: '' })], ...batchAndMovements(10) })
  await openPharmacy()
  await openTab('POS')
  await page.getByRole('button', { name: 'Add' }).first().click()
  expect(document.querySelector('.pos-grid')?.textContent ?? '').not.toContain('Add a product to start the sale.')

  await page.getByTestId('pos-charge').click()

  await expect.poll(() => document.querySelector('.pos-grid')?.textContent ?? '').toContain('Every sale line needs a description.')
  // The cart is intact: the empty-cart text is still absent and Charge stays.
  expect(document.querySelector('.pos-grid')?.textContent ?? '').not.toContain('Add a product to start the sale.')
  expect(document.querySelector('[data-testid="pos-charge"]')).not.toBeNull()
})

it('keeps the receive-stock lines when the invoice is a duplicate', async () => {
  await seed({
    products: [product()],
    suppliers: [{ id: 's-1', name: 'Vet Supply Co', version: 1 }],
    purchases: [{ id: 'pu-1', supplierId: 's-1', invoiceNumber: 'INV-001', receivedAt: '2026-12-01T10:00:00Z', totalMinor: 100000, lines: [], version: 1 }],
  })
  await openPharmacy()

  await page.getByRole('button', { name: 'Receive stock' }).first().click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabelText('Supplier invoice').fill('INV-001')
  await dialog.getByLabelText('Batch number').fill('A002')
  await dialog.getByLabelText('Expiry month').fill('2099-12')
  await dialog.getByLabelText('Quantity (box)').fill('10')
  await dialog.getByRole('button', { name: 'Receive stock' }).click()

  await expect.poll(() => document.body.textContent ?? '').toContain('This supplier invoice was already received.')
  // The dialog stayed open with the entered line intact.
  expect(document.querySelector('[role="dialog"]')).not.toBeNull()
  expect((document.querySelector('#receive-invoice') as HTMLInputElement | null)?.value).toBe('INV-001')
})

it('clamps the dispensing quantity to what is outstanding and keeps drafts on refusal', async () => {
  await seed({
    prescriptions: [
      {
        id: 'rx-1',
        patientName: 'Moo Daeng',
        lines: [{ id: 'rx-line-1', medication: 'Amoxicillin 50 mg', quantity: '10 box' }],
        createdAt: '2026-12-08T09:00:00.000Z',
        version: 1,
      },
    ],
    products: [product()],
    // Only one box on the shelf against ten prescribed.
    ...batchAndMovements(1),
  })
  await openPharmacy()
  await openTab('Dispensing')

  const quantity = page.getByLabelText('Quantity supplied for Amoxicillin 50 mg')
  await expect.poll(() => (document.querySelector('input[aria-label="Quantity supplied for Amoxicillin 50 mg"]') as HTMLInputElement | null)?.getAttribute('max') ?? '').toBe('10')

  // Typing past the outstanding prescribed quantity clamps back to it.
  await quantity.fill('99')
  await expect.poll(() => (document.querySelector('input[aria-label="Quantity supplied for Amoxicillin 50 mg"]') as HTMLInputElement | null)?.value ?? '').toBe('10')

  await page.getByRole('button', { name: 'Dispense', exact: true }).click()

  // The reducer refused (insufficient stock): the draft survives with its
  // quantity and the reason is on the panel.
  await expect.poll(() => document.querySelector('[role="alert"]')?.textContent ?? '').toContain('are available')
  expect((document.querySelector('input[aria-label="Quantity supplied for Amoxicillin 50 mg"]') as HTMLInputElement | null)?.value).toBe('10')
})

it('counts an early-morning sale in the reports Today period', async () => {
  const early = new Date()
  early.setHours(1, 30, 0, 0)
  await seed({ sales: [paidSale({ createdAt: early.toISOString() })] })
  await openPharmacy()
  await openTab('Reports')

  await page.getByRole('combobox', { name: 'Report period' }).click()
  await page.getByRole('option', { name: 'Today' }).click()

  await expect.poll(() => document.querySelector('.stat-chips')?.textContent ?? '').toContain('180.00')
})

it('falls back to the clinic name on the receipt, then prints the saved pharmacy name', async () => {
  await seed({ products: [product()], ...batchAndMovements(100), sales: [paidSale()] })
  await openPharmacy()
  await openTab('POS')
  await openSale()

  // The seeded pharmacy has no name yet: the clinic's name stands in.
  expect(document.querySelector('.receipt-head strong')?.textContent).toBe('Consistency Clinic')
  await page.getByRole('button', { name: 'Close' }).click()
  await expect.poll(() => document.querySelector('.receipt-head')).toBeNull()

  await openTab('Settings')
  await page.getByLabelText('Pharmacy name').fill('River Pharmacy')
  await page.getByLabelText('Phone').fill('02-000-0000')
  await page.getByTestId('save-pharmacy-identity').click()
  await new Promise((resolve) => setTimeout(resolve, 50))

  await openTab('POS')
  await openSale()
  expect(document.querySelector('.receipt-head strong')?.textContent).toBe('River Pharmacy')
})
