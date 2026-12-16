import { render } from '@testing-library/react-native'
import { ProductDetail } from '../product-detail'
import { pharmacyFixture } from './fixture'

describe('ProductDetail (#90)', () => {
  it('shows identity, derived available and on-hand quantities, and the minimum', async () => {
    const { getByText } = await render(<ProductDetail data={pharmacyFixture()} productId="p-amx" />)
    expect(getByText('Amoxicillin 250')).toBeTruthy()
    expect(getByText(/AMX-250 • Veterinary medicine/)).toBeTruthy()
    expect(getByText(/8850001/)).toBeTruthy()
    expect(getByText(/Available: 7 bottle/)).toBeTruthy()
    expect(getByText(/On hand: 11 bottle/)).toBeTruthy()
    expect(getByText(/Minimum stock: 5/)).toBeTruthy()
  })

  it('lists batches with expiry month, ledger-derived remaining and an expired badge', async () => {
    const { getByTestId, getByText } = await render(<ProductDetail data={pharmacyFixture()} productId="p-amx" />)
    expect(getByText(/Expiry: Jan 2000 • 4 bottle/)).toBeTruthy()
    expect(getByText(/Expiry: Jun 2099 • 7 bottle/)).toBeTruthy()
    expect(getByTestId('product-batch-expired-b-old')).toBeTruthy()
    expect(getByText('Expired')).toBeTruthy()
  })

  it('lists the movement history newest first with signed deltas', async () => {
    const screen = await render(<ProductDetail data={pharmacyFixture()} productId="p-amx" />)
    expect(screen.getByText('Retail sale • -3')).toBeTruthy()
    expect(screen.getByText('Purchase received • +10')).toBeTruthy()
    const list = screen.getByTestId('product-movement-list')
    const movements = (list.props as { data: { id: string }[] }).data
    expect(movements.map((movement) => movement.id)).toEqual(['m-sale', 'm-buy', 'm-oldbuy'])
  })

  it('shows the empty states for a product with no batches or movements', async () => {
    const { getByText } = await render(<ProductDetail data={pharmacyFixture()} productId="p-met" />)
    expect(getByText('No stock received for this product.')).toBeTruthy()
    expect(getByText('No stock movements yet.')).toBeTruthy()
  })

  it('shows not found for an unknown product', async () => {
    const { getByText } = await render(<ProductDetail data={pharmacyFixture()} productId="p-missing" />)
    expect(getByText('Product not found')).toBeTruthy()
  })
})
