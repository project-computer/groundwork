import { fireEvent, render } from '@testing-library/react-native'
import type { PharmacyAction, PharmacyState } from '@groundwork/clinic-core'
import { Compliance } from '../compliance'
import { pharmacyFixture } from './fixture'

const data = (): PharmacyState => {
  const base = pharmacyFixture()
  return {
    ...base,
    products: base.products.map((product) => (product.id === 'p-met' ? Object.assign({}, product, { regulatory: 'unclassified' as const }) : product)),
    pharmacy: { ...base.pharmacy, license: { licenseNumber: 'ข.ย.3-123', licenseType: 'ข.ย.3', responsiblePractitioner: 'Dr. Nu', premisesAddress: 'Bangkok', validUntil: '2000-01-01' } },
  }
}

describe('Compliance (#107)', () => {
  it('lists expired, low stock and unclassified records with the disclaimer', async () => {
    const screen = await render(<Compliance data={data()} onDispatch={jest.fn()} onExport={jest.fn()} />)
    expect(screen.getByTestId('expired-batch-b-old')).toBeTruthy()
    expect(screen.getByTestId('low-stock-p-dox')).toBeTruthy()
    expect(screen.getByTestId('low-stock-p-met')).toBeTruthy()
    expect(screen.getByText(/products have no regulatory classification/)).toBeTruthy()
    expect(screen.getByText(/The recorded license expired on/)).toBeTruthy()
    expect(screen.getByText('Recording the license does not make the pharmacy compliant.')).toBeTruthy()
  })

  it('saves the license profile through pharmacyUpdate', async () => {
    const onDispatch = jest.fn()
    const screen = await render(<Compliance data={pharmacyFixture()} onDispatch={onDispatch} onExport={jest.fn()} />)
    expect(screen.getByText('No license recorded', { exact: false })).toBeTruthy()
    await fireEvent.press(screen.getByTestId('license-edit'))
    await fireEvent.changeText(screen.getByTestId('license-number'), 'ข.ย.3-999')
    await fireEvent.changeText(screen.getByTestId('license-practitioner'), 'Dr. Somchai')
    await fireEvent.press(screen.getByTestId('license-save'))
    const action = onDispatch.mock.calls[0][0] as PharmacyAction
    expect(action.type).toBe('pharmacyUpdate')
    if (action.type !== 'pharmacyUpdate') throw new Error('unreachable')
    expect(action.patch.license).toMatchObject({ licenseNumber: 'ข.ย.3-999', responsiblePractitioner: 'Dr. Somchai' })
  })

  it('exports the compliance records as a text file through the share port', async () => {
    const onExport = jest.fn()
    const screen = await render(<Compliance data={data()} onDispatch={jest.fn()} onExport={onExport} />)
    await fireEvent.press(screen.getByTestId('compliance-export'))
    const [fileName, content] = onExport.mock.calls[0] as [string, string]
    expect(fileName).toMatch(/^vetcare-compliance-\d{4}-\d{2}-\d{2}\.txt$/)
    expect(content).toContain('VetCare compliance export')
    expect(content).toContain('Amoxicillin 250 | lot LOT-OLD')
    expect(content).toContain('Low stock:')
    expect(content).toContain('not proof of pharmacy compliance')
  })
})
