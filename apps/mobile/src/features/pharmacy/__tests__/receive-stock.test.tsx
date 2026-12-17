import { fireEvent, render, within } from '@testing-library/react-native'
import type { PharmacyAction, PharmacyState } from '@groundwork/clinic-core'
import { ReceiveStock } from '../receive-stock'
import { pharmacyFixture } from './fixture'

const dataWithSupplier = (): PharmacyState => ({
  ...pharmacyFixture(),
  suppliers: [{ id: 's1', name: 'Bangkok Vet Supply', version: 1 }],
})

const lastAction = (dispatch: jest.Mock): PharmacyAction => dispatch.mock.calls[0][0] as PharmacyAction

describe('ReceiveStock (#95)', () => {
  it('receives an invoice line with lot, expiry and unit cost in minor units', async () => {
    const onDispatch = jest.fn()
    const onSaved = jest.fn()
    const { getByTestId } = await render(<ReceiveStock data={dataWithSupplier()} onDispatch={onDispatch} onSaved={onSaved} />)
    await fireEvent.press(getByTestId('receive-supplier-s1'))
    await fireEvent.changeText(getByTestId('receive-invoice'), ' INV-1 ')
    await fireEvent.press(getByTestId('receive-product-0-p-amx'))
    await fireEvent.changeText(getByTestId('receive-quantity-0'), '5')
    await fireEvent.changeText(getByTestId('receive-unit-cost-0'), '12.50')
    await fireEvent.changeText(getByTestId('receive-lot-0'), 'LOT-9')
    await fireEvent.changeText(getByTestId('receive-expiry-0'), '2099-01')
    await fireEvent.press(getByTestId('receive-submit'))

    expect(onSaved).toHaveBeenCalledTimes(1)
    const action = lastAction(onDispatch)
    expect(action.type).toBe('purchaseReceive')
    if (action.type !== 'purchaseReceive') throw new Error('unreachable')
    expect(action.supplierId).toBe('s1')
    expect(action.invoiceNumber).toBe('INV-1')
    expect(action.lines).toEqual([{ productId: 'p-amx', batchNumber: 'LOT-9', expiryDate: '2099-01', quantity: 5, unitCostMinor: 1250 }])
  })

  it('receives several lines and can remove one', async () => {
    const onDispatch = jest.fn()
    const { getByTestId, queryByTestId } = await render(<ReceiveStock data={dataWithSupplier()} onDispatch={onDispatch} onSaved={jest.fn()} />)
    await fireEvent.press(getByTestId('receive-supplier-s1'))
    await fireEvent.changeText(getByTestId('receive-invoice'), 'INV-2')
    await fireEvent.press(getByTestId('receive-product-0-p-met'))
    await fireEvent.changeText(getByTestId('receive-quantity-0'), '3')
    await fireEvent.press(getByTestId('receive-add-line'))
    await fireEvent.press(getByTestId('receive-product-1-p-met'))
    await fireEvent.changeText(getByTestId('receive-quantity-1'), '4')
    await fireEvent.press(getByTestId('receive-remove-line-0'))
    expect(queryByTestId('receive-line-1')).toBeNull()
    await fireEvent.press(getByTestId('receive-submit'))
    const action = lastAction(onDispatch)
    if (action.type !== 'purchaseReceive') throw new Error('unreachable')
    expect(action.lines).toHaveLength(1)
    expect(action.lines[0]).toMatchObject({ productId: 'p-met', quantity: 4 })
  })

  it('refuses a duplicate supplier invoice and missing lot/expiry for a tracked product', async () => {
    const data: PharmacyState = {
      ...dataWithSupplier(),
      purchases: [{ id: 'pu1', supplierId: 's1', invoiceNumber: 'INV-1', receivedAt: '2026-01-01T09:00:00Z', totalMinor: 1000, lines: [], version: 1 }],
    }
    const onDispatch = jest.fn()
    const { getByTestId } = await render(<ReceiveStock data={data} onDispatch={onDispatch} onSaved={jest.fn()} />)
    await fireEvent.press(getByTestId('receive-supplier-s1'))
    await fireEvent.changeText(getByTestId('receive-invoice'), 'inv-1')
    await fireEvent.press(getByTestId('receive-submit'))
    expect(getByTestId('receive-form-error').props.children).toBe('This supplier invoice was already received. Use a new invoice or check the purchase history.')

    await fireEvent.changeText(getByTestId('receive-invoice'), 'INV-3')
    await fireEvent.press(getByTestId('receive-product-0-p-amx'))
    await fireEvent.changeText(getByTestId('receive-quantity-0'), '2')
    await fireEvent.press(getByTestId('receive-submit'))
    expect(getByTestId('receive-form-error').props.children).toBe('Enter the batch number for Amoxicillin 250.')
    await fireEvent.changeText(getByTestId('receive-lot-0'), 'LOT-3')
    await fireEvent.press(getByTestId('receive-submit'))
    expect(getByTestId('receive-form-error').props.children).toBe('Enter the expiry month for Amoxicillin 250.')
    expect(onDispatch).not.toHaveBeenCalled()
  })

  it('needs a supplier and a positive quantity', async () => {
    const onDispatch = jest.fn()
    const { getByTestId } = await render(<ReceiveStock data={dataWithSupplier()} onDispatch={onDispatch} onSaved={jest.fn()} />)
    await fireEvent.press(getByTestId('receive-submit'))
    expect(getByTestId('receive-form-error').props.children).toBe('Choose a supplier before receiving stock.')
    await fireEvent.press(getByTestId('receive-supplier-s1'))
    await fireEvent.changeText(getByTestId('receive-invoice'), 'INV-4')
    await fireEvent.press(getByTestId('receive-product-0-p-met'))
    await fireEvent.changeText(getByTestId('receive-quantity-0'), '0')
    await fireEvent.press(getByTestId('receive-submit'))
    expect(getByTestId('receive-form-error').props.children).toBe('Enter a quantity above zero for Metronidazole 500.')
    expect(onDispatch).not.toHaveBeenCalled()
  })

  it('settle-only-when-synced: the gate notice blocks a finalizing receipt and shows the last sync', async () => {
    const onDispatch = jest.fn()
    const gate = { message: 'This device is offline. Save the bill as a draft and settle it when the sync server is reachable.', lastSyncedAt: '2026-02-01T09:00:00Z' }
    const { getByTestId } = await render(<ReceiveStock data={dataWithSupplier()} onDispatch={onDispatch} onSaved={jest.fn()} syncGate={gate} />)
    expect(within(getByTestId('sync-gate-notice')).getByText(gate.message)).toBeTruthy()
    expect(within(getByTestId('sync-gate-notice')).getByText(/Last synced/)).toBeTruthy()
    await fireEvent.press(getByTestId('receive-supplier-s1'))
    await fireEvent.changeText(getByTestId('receive-invoice'), 'INV-9')
    await fireEvent.press(getByTestId('receive-product-0-p-met'))
    await fireEvent.changeText(getByTestId('receive-quantity-0'), '1')
    await fireEvent.press(getByTestId('receive-submit'))
    expect(getByTestId('receive-form-error').props.children).toBe(gate.message)
    expect(onDispatch).not.toHaveBeenCalled()
  })
})
