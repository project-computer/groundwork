import { fireEvent, render } from '@testing-library/react-native'
import type { PharmacyAction, Product } from '@groundwork/clinic-core'
import { ProductForm } from '../product-form'
import { pharmacyFixture } from './fixture'

const products = (): Product[] => pharmacyFixture().products
const lastAction = (dispatch: jest.Mock): PharmacyAction => dispatch.mock.calls[0][0] as PharmacyAction

describe('ProductForm (#93)', () => {
  it('creates a product with the desktop payload and closes', async () => {
    const onDispatch = jest.fn()
    const onSaved = jest.fn()
    const { getByTestId, getByText } = await render(<ProductForm products={products()} onDispatch={onDispatch} onSaved={onSaved} />)

    await fireEvent.changeText(getByTestId('product-name'), '  Ampicillin 500  ')
    await fireEvent.changeText(getByTestId('product-sku'), ' AMP-500 ')
    await fireEvent.changeText(getByTestId('product-barcode'), '8850099')
    await fireEvent.changeText(getByTestId('product-unit'), 'vial')
    await fireEvent.changeText(getByTestId('product-purchase-price'), '12.50')
    await fireEvent.changeText(getByTestId('product-selling-price'), '18')
    await fireEvent.changeText(getByTestId('product-minimum-stock'), '4')
    await fireEvent.press(getByTestId('product-regulatory-veterinary_medicine'))
    expect(getByText('Veterinary medicine')).toBeTruthy()
    await fireEvent.press(getByTestId('product-submit'))

    expect(onSaved).toHaveBeenCalledTimes(1)
    const action = lastAction(onDispatch)
    expect(action.type).toBe('productCreate')
    if (action.type !== 'productCreate') throw new Error('unreachable')
    expect(action.product).toMatchObject({
      name: 'Ampicillin 500',
      sku: 'AMP-500',
      barcode: '8850099',
      unit: 'vial',
      purchasePriceMinor: 1250,
      sellingPriceMinor: 1800,
      minimumStock: 4,
      regulatory: 'veterinary_medicine',
      category: 'medicine',
      type: 'medicine',
      trackBatches: true,
      trackExpiry: true,
    })
  })

  it('refuses a duplicate SKU (case-insensitive) with the reducer message and never dispatches', async () => {
    const onDispatch = jest.fn()
    const { getByTestId } = await render(<ProductForm products={products()} onDispatch={onDispatch} onSaved={jest.fn()} />)
    await fireEvent.changeText(getByTestId('product-name'), 'Copycat')
    await fireEvent.changeText(getByTestId('product-sku'), 'amx-250')
    await fireEvent.press(getByTestId('product-submit'))
    expect(getByTestId('product-form-error').props.children).toBe('SKU amx-250 is already used by another product.')
    expect(onDispatch).not.toHaveBeenCalled()
  })

  it('edits an existing product, keeping fields the form does not edit', async () => {
    const existing = products()[0]
    const onDispatch = jest.fn()
    const { getByTestId } = await render(<ProductForm products={products()} product={existing} onDispatch={onDispatch} onSaved={jest.fn()} />)
    expect(getByTestId('product-name').props.value).toBe('Amoxicillin 250')
    expect(getByTestId('product-purchase-price').props.value).toBe('10.00')
    await fireEvent.changeText(getByTestId('product-name'), 'Amoxicillin 500')
    await fireEvent.press(getByTestId('product-submit'))

    const action = lastAction(onDispatch)
    expect(action.type).toBe('productUpdate')
    if (action.type !== 'productUpdate') throw new Error('unreachable')
    expect(action.id).toBe('p-amx')
    expect(action.patch).toMatchObject({ name: 'Amoxicillin 500', sku: 'AMX-250', barcode: '8850001', regulatory: 'veterinary_medicine', trackExpiry: true })
  })

  it('validates the required fields and negative amounts before dispatching', async () => {
    const onDispatch = jest.fn()
    const { getByTestId } = await render(<ProductForm products={products()} onDispatch={onDispatch} onSaved={jest.fn()} />)
    await fireEvent.press(getByTestId('product-submit'))
    expect(getByTestId('product-form-error').props.children).toBe('Give the product a name.')
    await fireEvent.changeText(getByTestId('product-name'), 'Valid name')
    await fireEvent.press(getByTestId('product-submit'))
    expect(getByTestId('product-form-error').props.children).toBe('Give the product an SKU.')
    await fireEvent.changeText(getByTestId('product-sku'), 'NEW-1')
    await fireEvent.changeText(getByTestId('product-purchase-price'), '-1')
    await fireEvent.press(getByTestId('product-submit'))
    expect(getByTestId('product-form-error').props.children).toBe('Enter a valid purchase price.')
    expect(onDispatch).not.toHaveBeenCalled()
  })
})
