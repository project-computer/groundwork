import { fireEvent, render } from '@testing-library/react-native'
import { PaymentSheet } from '../payment-sheet'

describe('PaymentSheet (#101)', () => {
  it('pays by the selected method with an optional reference', async () => {
    const onPay = jest.fn()
    const { getByTestId } = await render(<PaymentSheet visible totalMinor={29900} currency="THB" onClose={jest.fn()} onPay={onPay} />)
    expect(getByTestId('payment-total').props.children).toContain('299.00')
    await fireEvent.press(getByTestId('payment-method-qr'))
    await fireEvent.changeText(getByTestId('payment-reference'), 'QR-123')
    await fireEvent.press(getByTestId('payment-pay'))
    expect(onPay).toHaveBeenCalledWith({ method: 'qr', reference: 'QR-123' })
  })

  it('cash shows the change due and refuses an amount below the total', async () => {
    const onPay = jest.fn()
    const { getByTestId } = await render(<PaymentSheet visible totalMinor={29900} currency="THB" onClose={jest.fn()} onPay={onPay} />)
    await fireEvent.changeText(getByTestId('payment-received'), '500')
    expect(getByTestId('payment-change').props.children).toContain('201.00')
    await fireEvent.changeText(getByTestId('payment-received'), '100')
    await fireEvent.press(getByTestId('payment-pay'))
    expect(getByTestId('payment-error').props.children).toBe('The amount received is less than the total.')
    expect(onPay).not.toHaveBeenCalled()
    await fireEvent.changeText(getByTestId('payment-received'), '300')
    await fireEvent.press(getByTestId('payment-pay'))
    expect(onPay).toHaveBeenCalledWith({ method: 'cash', reference: undefined })
  })

  it('only offers the methods enabled in Settings', async () => {
    const { getByTestId, queryByTestId } = await render(<PaymentSheet visible totalMinor={100} currency="THB" methods={['cash']} onClose={jest.fn()} onPay={jest.fn()} />)
    expect(getByTestId('payment-method-cash')).toBeTruthy()
    expect(queryByTestId('payment-method-qr')).toBeNull()
  })
})
