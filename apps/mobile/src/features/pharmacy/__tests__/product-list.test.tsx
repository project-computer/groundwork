import { fireEvent, render } from '@testing-library/react-native'
import type { PharmacyState } from '@groundwork/clinic-core'
import { ProductList } from '../product-list'
import { pharmacyFixture } from './fixture'

describe('ProductList (#90)', () => {
  it('lists products with SKU, regulatory classification, derived available stock and stock badge', async () => {
    const { getByText } = await render(<ProductList data={pharmacyFixture()} onOpenProduct={jest.fn()} />)
    // Available excludes the expired LOT-OLD batch: 10 received - 3 sold = 7, not 11 on hand.
    expect(getByText('AMX-250 • Veterinary medicine • 7 bottle')).toBeTruthy()
    expect(getByText('In stock')).toBeTruthy()
    // On hand exactly at the minimum is low stock.
    expect(getByText('DOX-100 • Controlled • 10 box')).toBeTruthy()
    expect(getByText('Low stock')).toBeTruthy()
    expect(getByText('MET-500 • General retail • 0 box')).toBeTruthy()
    expect(getByText('Out of stock')).toBeTruthy()
  })

  it('opens a product on row press', async () => {
    const onOpenProduct = jest.fn()
    const { getByTestId } = await render(<ProductList data={pharmacyFixture()} onOpenProduct={onOpenProduct} />)
    await fireEvent.press(getByTestId('product-row-p-dox'))
    expect(onOpenProduct).toHaveBeenCalledWith('p-dox')
  })

  it('search narrows by name, SKU and barcode', async () => {
    const { getByTestId, queryByText } = await render(<ProductList data={pharmacyFixture()} onOpenProduct={jest.fn()} />)
    await fireEvent.changeText(getByTestId('product-search'), 'doxycycline')
    expect(queryByText('Amoxicillin 250')).toBeNull()
    expect(queryByText('Doxycycline 100')).toBeTruthy()

    await fireEvent.changeText(getByTestId('product-search'), 'met-500')
    expect(queryByText('Doxycycline 100')).toBeNull()
    expect(queryByText('Metronidazole 500')).toBeTruthy()

    await fireEvent.changeText(getByTestId('product-search'), '8850001')
    expect(queryByText('Metronidazole 500')).toBeNull()
    expect(queryByText('Amoxicillin 250')).toBeTruthy()
  })

  it('shows the empty states for no products and for no matches', async () => {
    const empty: PharmacyState = { ...pharmacyFixture(), products: [], batches: [], stockMovements: [] }
    const screen = await render(<ProductList data={empty} onOpenProduct={jest.fn()} />)
    expect(screen.getByText('No products yet')).toBeTruthy()

    const filtered = await render(<ProductList data={pharmacyFixture()} onOpenProduct={jest.fn()} />)
    await fireEvent.changeText(filtered.getByTestId('product-search'), 'zzz')
    expect(filtered.getByText('No product matches the current search')).toBeTruthy()
    expect(filtered.queryByText('Amoxicillin 250')).toBeNull()
  })

  it('renders a 1,000-product list windowed and still finds the last row by search', async () => {
    const base = pharmacyFixture()
    const products = Array.from({ length: 1000 }, (_, i) => ({
      ...base.products[0],
      id: `p${i}`,
      name: `Product ${String(i).padStart(4, '0')}`,
      sku: `SKU-${String(i).padStart(4, '0')}`,
      barcode: undefined,
    }))
    const data: PharmacyState = { ...base, products, batches: [], stockMovements: [] }
    const { getByTestId, getByText, queryByText } = await render(<ProductList data={data} onOpenProduct={jest.fn()} />)
    expect(getByText('Product 0000')).toBeTruthy()
    expect(queryByText('Product 0999')).toBeNull()
    await fireEvent.changeText(getByTestId('product-search'), 'Product 0999')
    expect(getByText('Product 0999')).toBeTruthy()
    expect(queryByText('Product 0000')).toBeNull()
  })

  it('pull-to-refresh on the FlatList invokes onRefresh', async () => {
    const onRefresh = jest.fn()
    const screen = await render(<ProductList data={pharmacyFixture()} onOpenProduct={jest.fn()} onRefresh={onRefresh} />)
    const refreshControl = (screen.getByTestId('product-list').props as { refreshControl: { props: { onRefresh: () => void; refreshing: boolean } } })
      .refreshControl
    expect(refreshControl.props.refreshing).toBe(false)
    refreshControl.props.onRefresh()
    expect(onRefresh).toHaveBeenCalledTimes(1)
  })
})
