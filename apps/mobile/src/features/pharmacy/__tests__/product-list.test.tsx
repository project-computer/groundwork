import { fireEvent, render } from '@testing-library/react-native'
import { createEmptyPharmacyState, type PharmacyState, type Product } from '@groundwork/clinic-core'
import { ProductList } from '../product-list'

const product = (over: Partial<Product>): Product => ({
  id: 'pr1',
  name: 'Amoxicillin 250mg',
  sku: 'AMX250',
  barcode: '885000111',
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
  ...over,
})

const fixture = (): PharmacyState => ({
  ...createEmptyPharmacyState(),
  products: [
    product({}),
    product({ id: 'pr2', name: 'Bandage Roll', sku: 'BND1', barcode: undefined, category: 'medical_supply', type: 'supply', regulatory: 'medical_supply', unit: 'roll', minimumStock: 0 }),
    product({ id: 'pr3', name: 'Vitamin C', sku: 'VIT9', barcode: '885000999', category: 'medicine', type: 'medicine', regulatory: 'general_retail', unit: 'bottle', minimumStock: 0 }),
  ],
  batches: [
    { id: 'b1', productId: 'pr1', batchNumber: 'LOT-A', expiryDate: '2027-06', receivedAt: '2026-01-01T00:00:00.000Z', unitCostMinor: 800, version: 1 },
    { id: 'b3', productId: 'pr3', batchNumber: 'LOT-C', expiryDate: '2027-01', receivedAt: '2026-01-01T00:00:00.000Z', unitCostMinor: 500, version: 1 },
  ],
  stockMovements: [
    { id: 'm1', productId: 'pr1', batchId: 'b1', type: 'purchase_received', quantityDelta: 5, occurredAt: '2026-01-02T00:00:00.000Z', sourceType: 'purchase', sourceId: 'sup-1', version: 1 },
    { id: 'm3', productId: 'pr3', batchId: 'b3', type: 'purchase_received', quantityDelta: 20, occurredAt: '2026-01-02T00:00:00.000Z', sourceType: 'purchase', sourceId: 'sup-1', version: 1 },
  ],
})

describe('ProductList (#90 catalog)', () => {
  it('lists products with SKU, classification and derived stock; press opens detail', async () => {
    const onOpenProduct = jest.fn()
    const { getByTestId, getByText } = await render(<ProductList document={fixture()} today="2026-12-15" onOpenProduct={onOpenProduct} />)
    expect(getByText('Amoxicillin 250mg')).toBeTruthy()
    expect(getByText(/AMX250/)).toBeTruthy()
    expect(getByText(/Stock 5/)).toBeTruthy()
    await fireEvent.press(getByTestId('product-row-pr2'))
    expect(onOpenProduct).toHaveBeenCalledWith('pr2')
  }, 15000)

  it('badges low and out-of-stock products, not healthy ones', async () => {
    const { getByText } = await render(<ProductList document={fixture()} today="2026-12-15" onOpenProduct={jest.fn()} />)
    expect(getByText('Low stock')).toBeTruthy()
    expect(getByText('Out of stock')).toBeTruthy()
  })

  it('narrows by name, SKU and barcode search', async () => {
    const { getByTestId, queryByText } = await render(<ProductList document={fixture()} today="2026-12-15" onOpenProduct={jest.fn()} />)
    await fireEvent.changeText(getByTestId('product-search'), 'bandage')
    expect(queryByText('Amoxicillin 250mg')).toBeNull()
    expect(queryByText('Bandage Roll')).toBeTruthy()
    await fireEvent.changeText(getByTestId('product-search'), 'VIT9')
    expect(queryByText('Vitamin C')).toBeTruthy()
    expect(queryByText('Bandage Roll')).toBeNull()
    await fireEvent.changeText(getByTestId('product-search'), '885000111')
    expect(queryByText('Amoxicillin 250mg')).toBeTruthy()
    expect(queryByText('Vitamin C')).toBeNull()
  })

  it('shows the empty state when the catalog is empty', async () => {
    const empty = { ...fixture(), products: [] }
    const { getByText } = await render(<ProductList document={empty} today="2026-12-15" onOpenProduct={jest.fn()} />)
    expect(getByText('No products found.')).toBeTruthy()
  })
})
