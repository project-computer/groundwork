import { fireEvent, render, within } from '@testing-library/react-native'
import type { PharmacyAction } from '@groundwork/clinic-core'
import { StockAdjust } from '../stock-adjust'
import { pharmacyFixture } from './fixture'

const lastAction = (dispatch: jest.Mock): PharmacyAction => dispatch.mock.calls[0][0] as PharmacyAction

describe('StockAdjust (#95)', () => {
  it('a stock count enters the counted quantity as the delta from the batch balance', async () => {
    // b-good: 10 received - 3 sold = 7 remaining.
    const onDispatch = jest.fn()
    const onSaved = jest.fn()
    const { getByTestId } = await render(<StockAdjust data={pharmacyFixture()} batchId="b-good" onDispatch={onDispatch} onSaved={onSaved} />)
    expect(getByTestId('adjust-batch-b-good').props.accessibilityState.selected).toBe(true)
    await fireEvent.changeText(getByTestId('adjust-quantity'), '9')
    await fireEvent.changeText(getByTestId('adjust-reason'), 'Recounted the shelf')
    await fireEvent.press(getByTestId('adjust-submit'))
    expect(onSaved).toHaveBeenCalledTimes(1)
    const action = lastAction(onDispatch)
    expect(action).toMatchObject({ type: 'stockAdjust', batchId: 'b-good', kind: 'stock_count', quantityDelta: 2, reason: 'Recounted the shelf' })
  })

  it('a damage write-off removes the entered quantity and still needs a reason', async () => {
    const onDispatch = jest.fn()
    const { getByTestId } = await render(<StockAdjust data={pharmacyFixture()} batchId="b-good" onDispatch={onDispatch} onSaved={jest.fn()} />)
    await fireEvent.press(getByTestId('adjust-kind-damaged'))
    await fireEvent.changeText(getByTestId('adjust-quantity'), '2')
    await fireEvent.press(getByTestId('adjust-submit'))
    expect(getByTestId('adjust-form-error').props.children).toBe('Give a reason for the adjustment.')
    await fireEvent.changeText(getByTestId('adjust-reason'), 'Broken bottle')
    await fireEvent.press(getByTestId('adjust-submit'))
    expect(lastAction(onDispatch)).toMatchObject({ type: 'stockAdjust', kind: 'damaged', quantityDelta: -2 })
  })

  it('validates the quantity per reason type', async () => {
    const onDispatch = jest.fn()
    const { getByTestId } = await render(<StockAdjust data={pharmacyFixture()} batchId="b-good" onDispatch={onDispatch} onSaved={jest.fn()} />)
    await fireEvent.press(getByTestId('adjust-submit'))
    expect(getByTestId('adjust-form-error').props.children).toBe('Enter a quantity.')
    await fireEvent.changeText(getByTestId('adjust-quantity'), '-1')
    await fireEvent.press(getByTestId('adjust-submit'))
    expect(getByTestId('adjust-form-error').props.children).toBe('The counted quantity cannot be negative.')
    await fireEvent.press(getByTestId('adjust-kind-expired'))
    await fireEvent.changeText(getByTestId('adjust-quantity'), '0')
    await fireEvent.press(getByTestId('adjust-submit'))
    expect(getByTestId('adjust-form-error').props.children).toBe('Enter a quantity above zero to remove.')
    expect(onDispatch).not.toHaveBeenCalled()
  })

  it('settle-only-when-synced: a never-synced device is refused with guidance', async () => {
    const onDispatch = jest.fn()
    const gate = { message: 'Sync with the pharmacy server before changing shared stock.' }
    const { getByTestId } = await render(<StockAdjust data={pharmacyFixture()} batchId="b-good" onDispatch={onDispatch} onSaved={jest.fn()} syncGate={gate} />)
    expect(within(getByTestId('sync-gate-notice')).getByText('This device has not synced yet.')).toBeTruthy()
    await fireEvent.changeText(getByTestId('adjust-quantity'), '1')
    await fireEvent.changeText(getByTestId('adjust-reason'), 'Count')
    await fireEvent.press(getByTestId('adjust-submit'))
    expect(getByTestId('adjust-form-error').props.children).toBe(gate.message)
    expect(onDispatch).not.toHaveBeenCalled()
  })
})
