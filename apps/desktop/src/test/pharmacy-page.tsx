import { expect } from 'vitest'
import { cleanup, render } from 'vitest-browser-react'
import { page } from 'vitest/browser'
import { App } from '@/app/App'
import { createEmptyPharmacyState, type PharmacyState } from '@/shared/domain/pharmacy-document'
import { createEmptyClinicState } from '@/shared/domain/types'
import { clearPharmacyDocument, seedDocument, seedPharmacyDocument } from './document'

/** Shared harness for the pharmacy workspace component tests. */

export const pharmacyProduct = (overrides: Record<string, unknown> = {}) => ({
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

export const pharmacyBatch = (quantity: number) => ({
  batches: [
    { id: 'b-1', productId: 'pr-1', batchNumber: 'A001', expiryDate: '2027-02', receivedAt: '2026-12-01T10:00:00Z', unitCostMinor: 10000, version: 1 },
  ],
  stockMovements: [
    { id: 'm-1', productId: 'pr-1', batchId: 'b-1', type: 'purchase_received', quantityDelta: quantity, occurredAt: '2026-12-01T10:00:00Z', sourceType: 'purchase', sourceId: 'pu-1', version: 1 },
  ],
})

export const pharmacySale = (overrides: Record<string, unknown> = {}) => ({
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

/** Clinic shell doc (skips onboarding) + pharmacy doc seeded with overrides. */
export const seedPharmacy = async (overrides: Partial<PharmacyState> = {}): Promise<void> => {
  const shell = createEmptyClinicState(() => 'c-1')
  await seedDocument({
    ...shell,
    clinic: { ...shell.clinic, name: 'Consistency Clinic', timezone: 'Asia/Bangkok', currency: 'THB', setupComplete: true },
  })
  await seedPharmacyDocument({ ...createEmptyPharmacyState(), ...overrides })
}

export const openPharmacy = async (): Promise<void> => {
  await page.viewport(1280, 900)
  await render(<App />)
  await new Promise((resolve) => setTimeout(resolve, 50))
  await page.getByRole('button', { name: 'Pharmacy', exact: true }).click()
  await new Promise((resolve) => setTimeout(resolve, 50))
}

export const openPharmacyTab = async (name: string): Promise<void> => {
  await page.getByRole('tab', { name }).click()
  await new Promise((resolve) => setTimeout(resolve, 50))
}

export const openSale = async (): Promise<void> => {
  await page.getByRole('button', { name: 'Sales history' }).click()
  await page.getByRole('row').filter({ hasText: 'SL-2026-0001' }).click()
  await expect.poll(() => document.querySelector('.receipt-head strong')?.textContent ?? '').not.toBe('')
}

export const cleanupPharmacy = async (): Promise<void> => {
  cleanup()
  localStorage.clear()
  await clearPharmacyDocument()
}
