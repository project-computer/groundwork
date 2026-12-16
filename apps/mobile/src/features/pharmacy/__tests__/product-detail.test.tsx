import { render } from '@testing-library/react-native'
import { createEmptyPharmacyState, type PharmacyState } from '@groundwork/clinic-core'
import { ProductDetail } from '../product-detail'

const fixture = (): PharmacyState => ({
  ...createEmptyPharmacyState(),
  products: [
    {
      id: 'pr1',
      name: 'Amoxicillin 250mg',
      sku: 'AMX250',
      category: 'medicine',
      type: 'medicine',
      regulatory: 'veterinary_medicine',
      unit: 'tablet',
      purchasePriceMinor: 800,
      sellingPriceMinor: 1200,
      trackBatches: true,
      trackExpiry: true,
      minimumStock: 10,
      version: 1,
    },
  ],
  batches: [
    { id: 'b-old', productId: 'pr1', batchNumber: 'LOT-OLD', expiryDate: '2026-01', receivedAt: '2025-01-01T00:00:00.000Z', unitCostMinor: 700, version: 1 },
    { id: 'b1', productId: 'pr1', batchNumber: 'LOT-A', expiryDate: '2027-06', receivedAt: '2026-01-01T00:00:00.000Z', unitCostMinor: 800, version: 1 },
  ],
  stockMovements: [
    { id: 'm1', productId: 'pr1', batchId: 'b-old', type: 'purchase_received', quantityDelta: 4, occurredAt: '2025-01-02T00:00:00.000Z', sourceType: 'purchase', sourceId: 'sup-1', version: 1 },
    { id: 'm2', productId: 'pr1', batchId: 'b1', type: 'purchase_received', quantityDelta: 30, occurredAt: '2026-01-02T00:00:00.000Z', sourceType: 'purchase', sourceId: 'sup-1', version: 1 },
    { id: 'm3', productId: 'pr1', batchId: 'b1', type: 'retail_sale', quantityDelta: -5, occurredAt: '2026-12-07T10:00:00.000Z', sourceType: 'sale', sourceId: 'sale-1', version: 1 },
  ],
})

describe('ProductDetail (#90)', () => {
  it('shows batches with expiry/remaining, expired marker, and movement history newest first', async () => {
    const { getAllByText, getByText } = await render(<ProductDetail document={fixture()} productId="pr1" today="2026-12-15" />)
    expect(getByText('Amoxicillin 250mg')).toBeTruthy()
    // Available excludes the expired batch: 30 - 5 = 25; on hand includes it: 29.
    expect(getByText(/Stock: 25 Available/)).toBeTruthy()
    expect(getByText(/29 On hand/)).toBeTruthy()
    expect(getByText(/LOT-A/)).toBeTruthy()
    expect(getByText(/LOT-OLD/)).toBeTruthy()
    expect(getByText('Expired')).toBeTruthy()
    expect(getByText(/Retail sale/)).toBeTruthy()
    expect(getAllByText(/Purchase received/)).toHaveLength(2)
    expect(getByText(/7 Dec 2026/)).toBeTruthy()
  })

  it('shows the not-found state for an unknown product', async () => {
    const { getByText } = await render(<ProductDetail document={fixture()} productId="missing" today="2026-12-15" />)
    expect(getByText('Product not found.')).toBeTruthy()
  })
})
