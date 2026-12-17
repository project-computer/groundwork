import { fireEvent, render } from '@testing-library/react-native'
import {
  initialPharmacySession,
  pharmacyReducer,
  type PharmacyAction,
  type PharmacyState,
  type PharmacyStore,
} from '@groundwork/clinic-core'
import { memoryReducerPorts } from '../../../platform/memory'
import { Prescriptions } from '../prescriptions'
import { pharmacyFixture } from './fixture'

const PRESCRIPTION_ID = 'pr1'

const dataWithPrescription = (): PharmacyState => ({
  ...pharmacyFixture(),
  prescriptions: [
    {
      id: PRESCRIPTION_ID,
      patientName: 'Milo',
      lines: [
        { id: 'l1', medication: 'Amoxicillin 250', quantity: '5' },
        { id: 'l2', medication: 'Doxycycline 100', quantity: '2' },
        { id: 'l3', medication: 'Metronidazole 500' },
      ],
      createdAt: '2026-02-01T09:00:00Z',
      version: 1,
    },
  ],
})

/** Applies actions through the real reducer so FEFO and the guards are the core's. */
const liveHarness = (initial: PharmacyState) => {
  let store: PharmacyStore = { data: initial, session: initialPharmacySession }
  const dispatch = (action: PharmacyAction): void => {
    store = pharmacyReducer(store, action, memoryReducerPorts)
  }
  return { dispatch, data: () => store.data, lastRejection: () => store.session.lastRejection }
}

const openPrescription = async (screen: Awaited<ReturnType<typeof render>>) => {
  await fireEvent.press(screen.getByTestId(`prescription-row-${PRESCRIPTION_ID}`))
}

describe('Prescriptions (#105)', () => {
  it('dispenses FEFO from the first non-expired batch and never touches the expired one', async () => {
    const harness = liveHarness(dataWithPrescription())
    const screen = await render(<Prescriptions data={harness.data()} onDispatch={harness.dispatch} />)
    await openPrescription(screen)
    await fireEvent.press(screen.getByTestId('dispense-product-l1-p-amx'))
    await fireEvent.changeText(screen.getByTestId('dispense-quantity-l1'), '5')
    await fireEvent.press(screen.getByTestId('dispense-bill-toggle'))
    await fireEvent.press(screen.getByTestId('dispense-submit'))

    const dispensing = harness.data().dispensings[0]
    expect(dispensing?.lines).toHaveLength(1)
    // b-good expires 2099-06; b-old expired in 2000 and must never be selected.
    expect(dispensing?.lines[0]).toMatchObject({ productId: 'p-amx', batchId: 'b-good', quantity: 5, prescriptionLineId: 'l1' })
    expect(harness.data().stockMovements[0]).toMatchObject({ batchId: 'b-good', quantityDelta: -5, type: 'clinical_dispensing' })
  })

  it('refuses an oversell with the core code and creates no dispensing', async () => {
    const harness = liveHarness(dataWithPrescription())
    const screen = await render(<Prescriptions data={harness.data()} onDispatch={harness.dispatch} />)
    await openPrescription(screen)
    // l3 has no prescribed quantity; Metronidazole has no stock at all.
    await fireEvent.press(screen.getByTestId('dispense-product-l3-p-met'))
    await fireEvent.changeText(screen.getByTestId('dispense-quantity-l3'), '1')
    await fireEvent.press(screen.getByTestId('dispense-submit'))
    expect(harness.lastRejection()?.code).toBe('stock.insufficient')
    expect(harness.data().dispensings).toHaveLength(0)
  })

  it('bills a dispensing: right after dispensing, or later for an unbilled one', async () => {
    const harness = liveHarness(dataWithPrescription())
    const screen = await render(<Prescriptions data={harness.data()} onDispatch={harness.dispatch} />)
    await openPrescription(screen)
    await fireEvent.press(screen.getByTestId('dispense-product-l1-p-amx'))
    await fireEvent.press(screen.getByTestId('dispense-submit'))
    const dispensing = harness.data().dispensings[0]
    expect(dispensing?.saleId).toBeTruthy()
    expect(harness.data().sales[0]?.kind).toBe('clinical')

    // A second dispense (another line) without the bill toggle stays unbilled, then Bill creates the sale.
    await fireEvent.press(screen.getByTestId('dispense-product-l2-p-dox'))
    await fireEvent.press(screen.getByTestId('dispense-bill-toggle'))
    await fireEvent.press(screen.getByTestId('dispense-submit'))
    const unbilled = harness.data().dispensings.find((row) => !row.saleId)
    expect(unbilled).toBeTruthy()
    await screen.unmount()
    const reopened = await render(<Prescriptions data={harness.data()} onDispatch={harness.dispatch} />)
    await openPrescription(reopened)
    await fireEvent.press(reopened.getByTestId(`dispensing-bill-${unbilled!.id}`))
    expect(harness.data().dispensings.find((row) => row.id === unbilled!.id)?.saleId).toBeTruthy()
    expect(harness.data().sales).toHaveLength(2)
  })
})
