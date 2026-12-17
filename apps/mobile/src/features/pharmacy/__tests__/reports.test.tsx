import { fireEvent, render } from '@testing-library/react-native'
import { shiftDays, todayKey, type PharmacyState } from '@groundwork/clinic-core'
import { Reports } from '../reports'
import { pharmacyFixture } from './fixture'

const today = todayKey()

const dataWithMoney = (): PharmacyState => ({
  ...pharmacyFixture(),
  sales: [
    {
      id: 's-today',
      number: 'SL-2026-0001',
      kind: 'retail',
      lines: [{ id: 'sl1', productId: 'p-amx', description: 'Amoxicillin 250', quantity: 2, unitPriceMinor: 1500, sourceType: 'manual' }],
      discountMinor: 0,
      totalMinor: 3000,
      status: 'paid',
      payments: [],
      createdAt: `${today}T10:00:00Z`,
      version: 1,
    },
    {
      id: 's-old',
      number: 'SL-2026-0002',
      kind: 'retail',
      lines: [{ id: 'sl2', productId: 'p-dox', description: 'Doxycycline 100', quantity: 1, unitPriceMinor: 2500, sourceType: 'manual' }],
      discountMinor: 0,
      totalMinor: 2500,
      status: 'paid',
      payments: [],
      createdAt: `${shiftDays(today, -40)}T10:00:00Z`,
      version: 1,
    },
  ],
  refunds: [{ id: 'rf1', saleId: 's-today', amountMinor: 500, reason: 'return', restocked: false, refundedAt: `${today}T11:00:00Z`, version: 1 }],
  purchases: [{ id: 'pu1', supplierId: 's1', invoiceNumber: 'INV-1', receivedAt: `${today}T09:00:00Z`, totalMinor: 1000, lines: [], version: 1 }],
})

describe('Reports (#107)', () => {
  it('shows the period figures from the ledger (web formulas)', async () => {
    const { getByTestId } = await render(<Reports data={dataWithMoney()} />)
    // Default 30 days: only today's sale, refund and purchase.
    expect(getByTestId('report-revenue').props.children).toContain('30.00')
    expect(getByTestId('report-refunds').props.children).toContain('5.00')
    expect(getByTestId('report-purchases').props.children).toContain('10.00')
    expect(getByTestId('report-average').props.children).toContain('30.00')
    // Stock value at cost: (10−3)×฿10 + 4×฿9 + 10×฿20 = ฿306.
    expect(getByTestId('report-stock-value').props.children).toContain('306.00')
  })

  it('switching the period changes the figures', async () => {
    const { getByTestId, getByText } = await render(<Reports data={dataWithMoney()} />)
    await fireEvent.press(getByText('All'))
    expect(getByTestId('report-revenue').props.children).toContain('55.00')
    expect(getByTestId('report-average').props.children).toContain('27.50')
    await fireEvent.press(getByText('Today'))
    expect(getByTestId('report-revenue').props.children).toContain('30.00')
    await fireEvent.press(getByText('7 days'))
    expect(getByTestId('report-revenue').props.children).toContain('30.00')
  })

  it('ranks the top products by quantity in the period', async () => {
    const { getByText, queryByText } = await render(<Reports data={dataWithMoney()} />)
    expect(getByText('Amoxicillin 250')).toBeTruthy()
    expect(queryByText('Doxycycline 100')).toBeNull()
    await fireEvent.press(getByText('All'))
    expect(getByText('Doxycycline 100')).toBeTruthy()
  })
})
