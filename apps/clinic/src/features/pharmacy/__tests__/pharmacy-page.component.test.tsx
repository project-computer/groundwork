import '@/shared/styles/index.css'
import { afterEach, expect, it } from 'vitest'
import { cleanup, render } from 'vitest-browser-react'
import { page } from 'vitest/browser'
import { App } from '@/app/App'
import { seedDocument as persistDocument } from '@/test/document'

/**
 * The pharmacy workspace in the real app shell: the landing summary, the
 * catalog dialog and the receiving flow that feeds the stock ledger.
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

const seed = (overrides: Record<string, unknown> = {}) =>
  persistDocument({
      clinic: { id: 'c-1', name: 'Consistency Clinic', timezone: 'Asia/Bangkok', currency: 'THB', setupComplete: true },
      owners: [],
      patients: [],
      appointments: [],
      visits: [],
      attachments: [],
      products: [],
      suppliers: [],
      purchases: [],
      batches: [],
      stockMovements: [],
      audit: [],
      ...overrides,
    })

/** Two products with stock: one near expiry, one below its minimum. */
const seeded = async () =>
  await seed({
    products: [product(), product({ id: 'pr-2', name: 'Recovery kibble', sku: 'FOOD-01', category: 'pet_food', type: 'food', regulatory: 'general_retail', trackExpiry: false, trackBatches: false, minimumStock: 5 })],
    suppliers: [{ id: 's-1', name: 'Vet Supply Co', version: 1 }],
    batches: [
      { id: 'b-1', productId: 'pr-1', batchNumber: 'A001', expiryDate: '2027-02', receivedAt: '2026-12-01T10:00:00Z', unitCostMinor: 10000, version: 1 },
      { id: 'b-2', productId: 'pr-2', batchNumber: 'N/A', receivedAt: '2026-12-01T10:00:00Z', unitCostMinor: 5000, version: 1 },
    ],
    stockMovements: [
      { id: 'm-1', productId: 'pr-1', batchId: 'b-1', type: 'purchase_received', quantityDelta: 100, occurredAt: '2026-12-01T10:00:00Z', sourceType: 'purchase', sourceId: 'pu-1', version: 1 },
      { id: 'm-2', productId: 'pr-2', batchId: 'b-2', type: 'purchase_received', quantityDelta: 2, occurredAt: '2026-12-01T10:00:00Z', sourceType: 'purchase', sourceId: 'pu-1', version: 1 },
    ],
    purchases: [{ id: 'pu-1', supplierId: 's-1', invoiceNumber: 'INV-001', receivedAt: '2026-12-01T10:00:00Z', totalMinor: 1_010_000, lines: [], version: 1 }],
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

afterEach(() => {
  cleanup()
  localStorage.clear()
})

it('lands on an operational summary and lets a product be edited from the catalog', async () => {
  await seeded()
  await openPharmacy()

  const chips = document.querySelector('.stat-chips')?.textContent ?? ''
  expect(chips).toContain('products')
  expect(chips).toContain('units on hand')
  // The near-expiry batch and the low-stock product both surface on the landing.
  const attention = document.querySelector('.dashboard-grid')?.textContent ?? ''
  expect(attention).toContain('Amoxicillin 50 mg')
  expect(attention).toContain('Recovery kibble')
  expect(attention).toContain('Check soon')

  await openTab('Products')
  expect(document.querySelectorAll('.products-table .table-row')).toHaveLength(2)

  await page.getByRole('row').filter({ hasText: 'Amoxicillin 50 mg' }).click()
  // A catalog row opens the product detail; editing starts from there.
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Amoxicillin 50 mg')
  await page.getByRole('button', { name: 'Edit product' }).click()
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Edit product')

  // The dialog catches an empty SKU before the store ever sees it…
  await page.getByLabelText('SKU').fill('')
  await page.getByRole('button', { name: 'Save changes' }).click()
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Give the product an SKU.')

  // …and a valid edit goes through the reducer into the table.
  await page.getByLabelText('SKU').fill('AMOX-51')
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect.poll(() => document.querySelector('.products-table')?.textContent ?? '').toContain('AMOX-51')
  expect(document.querySelector('[role="dialog"]')).toBeNull()
})

it('receives a supplier delivery into a batch and shows it in inventory and purchasing', async () => {
  await seed({ products: [product()], suppliers: [{ id: 's-1', name: 'Vet Supply Co', version: 1 }] })
  await openPharmacy()

  await page.getByRole('button', { name: 'Receive stock' }).first().click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabelText('Supplier invoice').fill('INV-100')
  await dialog.getByLabelText('Batch number').fill('A001')
  await dialog.getByLabelText('Expiry month').fill('2099-12')
  await dialog.getByLabelText('Quantity (box)').fill('10')
  await dialog.getByLabelText('Unit cost').fill('100')
  await dialog.getByRole('button', { name: 'Receive stock' }).click()

  await expect.poll(() => document.querySelector('[role="dialog"]')).toBeNull()

  await openTab('Inventory')
  const batchRow = document.querySelector('.batches-table .table-row')
  expect(batchRow?.textContent).toContain('A001')
  expect(batchRow?.textContent).toContain('10')
  expect(batchRow?.textContent).toContain('Available')

  await openTab('Purchasing')
  expect(document.querySelector('.purchases-table')?.textContent).toContain('INV-100')
})

it('sells a product at the POS and shows the paid bill in the history', async () => {
  seeded()
  await openPharmacy()

  await page.getByRole('tab', { name: 'POS' }).click()
  await page.getByRole('button', { name: 'Add' }).first().click()
  expect(document.querySelector('.pos-grid')?.textContent).toContain('Amoxicillin 50 mg')

  await page.getByTestId('pos-charge').click()

  // The cart empties and the sale is in the history as paid.
  await expect.poll(() => document.querySelector('.pos-grid')?.textContent ?? '').toContain('Add a product to start the sale.')
  await page.getByRole('button', { name: 'Sales history' }).click()
  const history = document.querySelector('.bills-table')?.textContent ?? ''
  expect(history).toContain('SL-')
  expect(history).toContain('Paid')

  // The ledger, not the screen total, is what changed the batch.
  await openTab('Inventory')
  expect(document.querySelector('.batches-table .table-row')?.textContent).toContain('99 box')
})
