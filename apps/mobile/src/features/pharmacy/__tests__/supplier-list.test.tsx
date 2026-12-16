import { fireEvent, render } from '@testing-library/react-native'
import type { PharmacyAction, Supplier } from '@groundwork/clinic-core'
import { SupplierList } from '../supplier-list'

const suppliers = (): Supplier[] => [
  { id: 's1', name: 'Bangkok Vet Supply', phone: '02-111-2222', version: 1 },
  { id: 's2', name: 'Chiang Mai Meds', version: 1 },
]
const lastAction = (dispatch: jest.Mock): PharmacyAction => dispatch.mock.calls[0][0] as PharmacyAction

describe('SupplierList (#93)', () => {
  it('lists suppliers and adds one from the sheet', async () => {
    const onDispatch = jest.fn()
    const { getByTestId, getByText, queryByTestId } = await render(<SupplierList suppliers={suppliers()} onDispatch={onDispatch} />)
    expect(getByText('Bangkok Vet Supply')).toBeTruthy()
    expect(getByText('02-111-2222')).toBeTruthy()

    await fireEvent.press(getByTestId('supplier-add'))
    await fireEvent.changeText(getByTestId('supplier-name'), '  Phuket Pharma  ')
    await fireEvent.changeText(getByTestId('supplier-phone'), '076-333-444')
    await fireEvent.press(getByTestId('supplier-submit'))

    const action = lastAction(onDispatch)
    expect(action.type).toBe('supplierCreate')
    if (action.type !== 'supplierCreate') throw new Error('unreachable')
    expect(action.supplier).toEqual({ name: 'Phuket Pharma', phone: '076-333-444', email: undefined, address: undefined })
    expect(queryByTestId('supplier-submit')).toBeNull()
  })

  it('edits a supplier from its row', async () => {
    const onDispatch = jest.fn()
    const { getByTestId } = await render(<SupplierList suppliers={suppliers()} onDispatch={onDispatch} />)
    await fireEvent.press(getByTestId('supplier-row-s1'))
    expect(getByTestId('supplier-name').props.value).toBe('Bangkok Vet Supply')
    await fireEvent.changeText(getByTestId('supplier-address'), 'Bangkok')
    await fireEvent.press(getByTestId('supplier-submit'))

    const action = lastAction(onDispatch)
    expect(action.type).toBe('supplierUpdate')
    if (action.type !== 'supplierUpdate') throw new Error('unreachable')
    expect(action.id).toBe('s1')
    expect(action.patch).toMatchObject({ name: 'Bangkok Vet Supply', address: 'Bangkok' })
  })

  it('refuses a duplicate name and a blank name without dispatching', async () => {
    const onDispatch = jest.fn()
    const { getByTestId } = await render(<SupplierList suppliers={suppliers()} onDispatch={onDispatch} />)
    await fireEvent.press(getByTestId('supplier-add'))
    await fireEvent.press(getByTestId('supplier-submit'))
    expect(getByTestId('supplier-form-error').props.children).toBe('Give the supplier a name.')
    await fireEvent.changeText(getByTestId('supplier-name'), 'chiang mai meds')
    await fireEvent.press(getByTestId('supplier-submit'))
    expect(getByTestId('supplier-form-error').props.children).toBe('chiang mai meds is already in the supplier list.')
    expect(onDispatch).not.toHaveBeenCalled()
  })
})
