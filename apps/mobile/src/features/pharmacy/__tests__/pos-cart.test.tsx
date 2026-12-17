import { fireEvent, render } from '@testing-library/react-native'
import {
  initialPharmacySession,
  pharmacyReducer,
  type PharmacyAction,
  type PharmacyState,
  type PharmacyStore,
} from '@groundwork/clinic-core'
import { memoryReducerPorts } from '../../../platform/memory'
import { PosCart } from '../pos-cart'
import { pharmacyFixture } from './fixture'

/** Applies actions through the real reducer so held bills round-trip like a restart. */
const liveHarness = (initial: PharmacyState) => {
  let store: PharmacyStore = { data: initial, session: initialPharmacySession }
  const dispatch = (action: PharmacyAction): void => {
    store = pharmacyReducer(store, action, memoryReducerPorts)
  }
  return {
    dispatch,
    data: () => store.data,
    lastRejection: () => store.session.lastRejection,
  }
}

describe('PosCart (#97)', () => {
  it('adds a product by search, edits quantity and holds the bill without moving stock', async () => {
    const harness = liveHarness(pharmacyFixture())
    const screen = await render(<PosCart data={harness.data()} onDispatch={harness.dispatch} />)
    await fireEvent.changeText(screen.getByTestId('pos-search'), 'amox')
    await fireEvent.press(screen.getByTestId('pos-result-p-amx'))
    expect(screen.getByTestId('pos-line-p-amx')).toBeTruthy()
    await fireEvent.changeText(screen.getByTestId('pos-quantity-p-amx'), '2')
    await fireEvent.changeText(screen.getByTestId('pos-discount'), '1.00')
    // 2 × 15.00 − 1.00 discount
    expect(screen.getByTestId('pos-total').props.children).toContain('29.00')

    await fireEvent.press(screen.getByTestId('pos-hold'))
    const held = harness.data().sales[0]
    expect(held?.status).toBe('open')
    expect(held?.totalMinor).toBe(2900)
    expect(held?.lines[0]).toMatchObject({ productId: 'p-amx', quantity: 2, unitPriceMinor: 1500 })
    expect(harness.data().stockMovements).toHaveLength(pharmacyFixture().stockMovements.length)
    expect(harness.data().batches).toHaveLength(pharmacyFixture().batches.length)
  })

  it('a held bill survives a restart and can be loaded back into the cart', async () => {
    const harness = liveHarness(pharmacyFixture())
    const first = await render(<PosCart data={harness.data()} onDispatch={harness.dispatch} />)
    await fireEvent.changeText(first.getByTestId('pos-search'), '8850001')
    await fireEvent.press(first.getByTestId('pos-result-p-amx'))
    await fireEvent.press(first.getByTestId('pos-hold'))
    await first.unmount()

    const held = harness.data().sales[0]
    const restarted = await render(<PosCart data={harness.data()} onDispatch={harness.dispatch} />)
    await fireEvent.press(restarted.getByText(/Open bills/))
    await fireEvent.press(restarted.getByTestId('pos-bill-' + held?.id))
    await fireEvent.press(restarted.getByTestId('pos-load-bill'))
    expect(restarted.getByTestId('pos-line-p-amx')).toBeTruthy()
    expect(restarted.getByTestId('pos-quantity-p-amx').props.value).toBe('1')
  })

  it('refuses an empty bill and a discount above the subtotal', async () => {
    const harness = liveHarness(pharmacyFixture())
    const screen = await render(<PosCart data={harness.data()} onDispatch={harness.dispatch} />)
    await fireEvent.press(screen.getByTestId('pos-hold'))
    expect(screen.getByTestId('pos-error').props.children).toBe('Add at least one item to the bill.')

    await fireEvent.changeText(screen.getByTestId('pos-search'), 'doxy')
    await fireEvent.press(screen.getByTestId('pos-result-p-dox'))
    await fireEvent.changeText(screen.getByTestId('pos-discount'), '99')
    await fireEvent.press(screen.getByTestId('pos-hold'))
    expect(screen.getByTestId('pos-error').props.children).toBe('The discount must be between zero and the subtotal.')
    expect(harness.data().sales).toHaveLength(0)

    await fireEvent.changeText(screen.getByTestId('pos-search'), 'met')
    await fireEvent.press(screen.getByTestId('pos-result-p-met'))
    await fireEvent.changeText(screen.getByTestId('pos-quantity-p-met'), '0')
    await fireEvent.press(screen.getByTestId('pos-hold'))
    expect(screen.getByTestId('pos-error').props.children).toBe('Every line needs a quantity above zero.')
  })

  it('charges the cart: payment settles once, allocates stock and shows the receipt', async () => {
    const harness = liveHarness(pharmacyFixture())
    const screen = await render(<PosCart data={harness.data()} onDispatch={harness.dispatch} />)
    await fireEvent.changeText(screen.getByTestId('pos-search'), 'amox')
    await fireEvent.press(screen.getByTestId('pos-result-p-amx'))
    await fireEvent.press(screen.getByTestId('pos-charge'))
    expect(screen.getByTestId('payment-total').props.children).toContain('15.00')
    await fireEvent.changeText(screen.getByTestId('payment-received'), '20')
    expect(screen.getByTestId('payment-change').props.children).toContain('5.00')
    await fireEvent.press(screen.getByTestId('payment-pay'))

    const paid = harness.data().sales[0]
    expect(paid?.status).toBe('paid')
    expect(paid?.payments[0]?.method).toBe('cash')
    expect(harness.data().stockMovements).toHaveLength(pharmacyFixture().stockMovements.length + 1)

    await screen.unmount()
    const restarted = await render(<PosCart data={harness.data()} onDispatch={harness.dispatch} />)
    await fireEvent.press(restarted.getByText('History'))
    await fireEvent.press(restarted.getByTestId('pos-history-' + paid?.id))
    expect(restarted.getByText('Baan Sathorn Pharmacy')).toBeTruthy()
    expect(restarted.getByTestId(`pos-receipt-payment-${paid?.payments[0]?.id}`)).toBeTruthy()
  })

  it('settles an open bill exactly once: a second settle is refused with a code', async () => {
    const harness = liveHarness(pharmacyFixture())
    const screen = await render(<PosCart data={harness.data()} onDispatch={harness.dispatch} />)
    await fireEvent.changeText(screen.getByTestId('pos-search'), 'amox')
    await fireEvent.press(screen.getByTestId('pos-result-p-amx'))
    await fireEvent.press(screen.getByTestId('pos-hold'))
    const held = harness.data().sales[0]
    await screen.unmount()
    const reopened = await render(<PosCart data={harness.data()} onDispatch={harness.dispatch} />)
    await fireEvent.press(reopened.getByText(/Open bills/))
    await fireEvent.press(reopened.getByTestId('pos-bill-' + held?.id))
    await fireEvent.press(reopened.getByTestId('pos-settle-bill'))
    await fireEvent.press(reopened.getByTestId('payment-pay'))

    expect(harness.data().sales[0]?.status).toBe('paid')
    const movements = harness.data().stockMovements.length
    harness.dispatch({ type: 'saleSettle', saleId: held!.id, payment: { method: 'cash' } })
    expect(harness.lastRejection()?.code).toBe('sale.not_open')
    expect(harness.data().stockMovements).toHaveLength(movements)
  })

  it('refunds a paid sale with a stock return; a second refund is refused', async () => {
    const harness = liveHarness(pharmacyFixture())
    const screen = await render(<PosCart data={harness.data()} onDispatch={harness.dispatch} />)
    await fireEvent.changeText(screen.getByTestId('pos-search'), 'amox')
    await fireEvent.press(screen.getByTestId('pos-result-p-amx'))
    await fireEvent.press(screen.getByTestId('pos-charge'))
    await fireEvent.press(screen.getByTestId('payment-pay'))
    const paid = harness.data().sales[0]
    await screen.unmount()

    const reopened = await render(<PosCart data={harness.data()} onDispatch={harness.dispatch} />)
    await fireEvent.press(reopened.getByText('History'))
    await fireEvent.press(reopened.getByTestId('pos-history-' + paid?.id))
    expect(reopened.getByTestId('refund-amount').props.value).toBe('15.00')
    await fireEvent.changeText(reopened.getByTestId('refund-reason'), 'Customer returned')
    await fireEvent.press(reopened.getByTestId('refund-restock'))
    await fireEvent.press(reopened.getByTestId('refund-submit'))

    const refund = harness.data().refunds[0]
    expect(refund).toMatchObject({ saleId: paid?.id, amountMinor: 1500, reason: 'Customer returned', restocked: true })
    // The original Sale is never deleted; it stays paid with the refund recorded.
    expect(harness.data().sales[0]?.status).toBe('paid')
    expect(harness.data().stockMovements.filter((movement) => movement.type === 'customer_return')).toHaveLength(1)

    harness.dispatch({ type: 'saleRefund', saleId: paid!.id, amountMinor: 100, reason: 'again', restock: false })
    expect(harness.lastRejection()?.code).toBe('refund.invalid_amount')
  })

  it('a partial refund without the stock return moves no stock', async () => {
    const harness = liveHarness(pharmacyFixture())
    const screen = await render(<PosCart data={harness.data()} onDispatch={harness.dispatch} />)
    await fireEvent.changeText(screen.getByTestId('pos-search'), 'doxy')
    await fireEvent.press(screen.getByTestId('pos-result-p-dox'))
    await fireEvent.press(screen.getByTestId('pos-charge'))
    await fireEvent.press(screen.getByTestId('payment-pay'))
    const paid = harness.data().sales[0]
    await screen.unmount()

    const reopened = await render(<PosCart data={harness.data()} onDispatch={harness.dispatch} />)
    await fireEvent.press(reopened.getByText('History'))
    await fireEvent.press(reopened.getByTestId('pos-history-' + paid?.id))
    await fireEvent.changeText(reopened.getByTestId('refund-amount'), '5.00')
    await fireEvent.changeText(reopened.getByTestId('refund-reason'), 'Damaged box')
    await fireEvent.press(reopened.getByTestId('refund-submit'))

    expect(harness.data().refunds[0]).toMatchObject({ amountMinor: 500, restocked: false })
    expect(harness.data().stockMovements.filter((movement) => movement.type === 'customer_return')).toHaveLength(0)
  })
})
