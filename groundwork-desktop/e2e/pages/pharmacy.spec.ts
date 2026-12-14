import { expect, test } from '@playwright/test'

// Page tests stay shell-level: the boundary between the two documents and the
// counter's own stock. Detailed forms are covered by component tests.
// No imports from src/: the dev server serves the compiled app.

const clinicDocument = {
  clinic: { id: 'clinic-e2e', name: 'E2E Clinic', timezone: 'Asia/Bangkok', currency: 'THB', setupComplete: true },
  owners: [{ id: 'o-1', name: 'Clinic Owner', phone: '0810000000', version: 1 }],
  patients: [{ id: 'p-1', ownerId: 'o-1', mrn: 'PT-2026-0001', name: 'Clinic Pet', species: 'Dog', breed: '', sex: 'Male', birthDate: '', allergies: [], medicalAlerts: [], version: 1 }],
  appointments: [],
  visits: [],
  attachments: [],
  audit: [],
}

const pharmacyDocument = {
  pharmacy: { id: 'pharmacy-e2e', name: 'E2E Pharmacy', timezone: 'Asia/Bangkok', currency: 'THB', setupComplete: true },
  customers: [],
  prescriptions: [],
  products: [
    {
      id: 'pr-1',
      name: 'Pharmacy Medicine',
      sku: 'PH-1',
      category: 'medicine',
      type: 'medicine',
      regulatory: 'veterinary_medicine',
      unit: 'box',
      purchasePriceMinor: 10000,
      sellingPriceMinor: 15000,
      trackBatches: true,
      trackExpiry: true,
      minimumStock: 2,
      version: 1,
    },
  ],
  suppliers: [{ id: 's-1', name: 'Pharmacy Supplier', version: 1 }],
  purchases: [],
  batches: [{ id: 'b-1', productId: 'pr-1', batchNumber: 'A001', expiryDate: '2099-12', receivedAt: '2026-12-08T00:00:00Z', unitCostMinor: 10000, version: 1 }],
  stockMovements: [
    {
      id: 'm-1',
      productId: 'pr-1',
      batchId: 'b-1',
      type: 'purchase_received',
      quantityDelta: 50,
      occurredAt: '2026-12-08T00:00:00Z',
      sourceType: 'purchase',
      sourceId: 'pu-x',
      version: 1,
    },
  ],
  dispensings: [],
  sales: [],
  refunds: [],
  audit: [],
}

/** Both documents, through the localStorage keys the browser build migrates on first load. */
const seedBoth = async (page: import('@playwright/test').Page) => {
  await page.addInitScript(
    ({ clinic, pharmacy }) => {
      window.localStorage.setItem('vetcare:state:v1', JSON.stringify(clinic))
      window.localStorage.setItem('vetcare:pharmacy-state:v1', JSON.stringify(pharmacy))
    },
    { clinic: clinicDocument, pharmacy: pharmacyDocument },
  )
}

test('the clinic and the pharmacy are separate documents in one shell', async ({ page }) => {
  await seedBoth(page)
  await page.goto('/')

  // The clinic starts with its own records and none of the pharmacy's.
  await expect(page.getByText('Clinic Pet').first()).toBeVisible()
  await expect(page.getByText('Pharmacy Medicine')).toHaveCount(0)

  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'Pharmacy', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Pharmacy', exact: true })).toBeVisible()
  await page.getByRole('tab', { name: 'Products' }).click()
  await expect(page.getByText('Pharmacy Medicine').first()).toBeVisible()
  await expect(page.getByText('Clinic Pet')).toHaveCount(0)

  // And the clinic never picks up pharmacy records.
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'Patients', exact: true }).click()
  await expect(page.getByText('Clinic Pet').first()).toBeVisible()
  await expect(page.getByText('Pharmacy Medicine')).toHaveCount(0)
})

test('the pharmacy workspace speaks Thai', async ({ page }) => {
  await seedBoth(page)
  await page.goto('/')

  await page.getByRole('button', { name: 'Switch language to Thai' }).click()
  await page.getByRole('navigation', { name: 'เมนูหลัก' }).getByRole('button', { name: 'ร้านขายยา', exact: true }).click()

  await expect(page.getByRole('heading', { name: 'ร้านขายยา', exact: true })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'สินค้า', exact: true })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'การจ่ายยา' })).toBeVisible()
})

test('the pharmacy counter sells from the pharmacy stock', async ({ page }) => {
  await seedBoth(page)
  await page.goto('/')

  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'Pharmacy', exact: true }).click()
  await page.getByRole('tab', { name: 'POS' }).click()
  await page.getByRole('button', { name: 'Add' }).first().click()
  await page.getByTestId('pos-charge').click()

  await expect(page.getByText('Add a product to start the sale.')).toBeVisible()
  await page.getByRole('button', { name: 'Sales history' }).click()
  await expect(page.getByText(/SL-\d{4}-0001/)).toBeVisible()
  await expect(page.getByText('Paid').first()).toBeVisible()

  // The sale consumed one unit of the batch through the ledger.
  await page.getByRole('tab', { name: 'Inventory' }).click()
  await expect(page.locator('.batches-table .table-row').first()).toContainText('49')
})
