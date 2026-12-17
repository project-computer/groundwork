import { fireEvent, render } from '@testing-library/react-native'
import { newVisit, type Patient, type PharmacyAction, type Visit } from '@groundwork/clinic-core'
import { VisitPrescription } from '../visit-prescription'

const patient: Patient = { id: 'p1', ownerId: 'o1', mrn: 'PT-2026-0001', name: 'Milo', species: 'Dog', breed: 'Golden Retriever', sex: 'Male', birthDate: '2024-01-01', allergies: [], medicalAlerts: [], version: 1 }

const visitWithRx = (): Visit => ({
  ...newVisit('v1', 'p1', '2026-02-01T09:00:00Z'),
  rx: { items: [{ id: 'r1', medication: 'Otifree', dose: '2 drops', route: 'ears', frequency: 'BID', duration: '7 days', quantity: '1', instructions: 'both ears' }] },
})

describe('VisitPrescription (#105)', () => {
  it('turns the RX items into a prescription and offers the pharmacy', async () => {
    const onDispatch = jest.fn()
    const onOpenPharmacy = jest.fn()
    const screen = await render(<VisitPrescription visit={visitWithRx()} patient={patient} onDispatch={onDispatch} onOpenPharmacy={onOpenPharmacy} />)
    expect(screen.queryByTestId('visit-open-pharmacy')).toBeNull()
    await fireEvent.press(screen.getByTestId('visit-create-prescription'))
    const action = onDispatch.mock.calls[0][0] as PharmacyAction
    expect(action.type).toBe('prescriptionCreate')
    if (action.type !== 'prescriptionCreate') throw new Error('unreachable')
    expect(action.prescription).toMatchObject({
      patientName: 'Milo',
      species: 'Dog',
      lines: [{ medication: 'Otifree', dose: '2 drops', route: 'ears', frequency: 'BID', duration: '7 days', quantity: '1', instructions: 'both ears' }],
    })
    expect(screen.getByText('Prescription sent to the pharmacy.')).toBeTruthy()
    await fireEvent.press(screen.getByTestId('visit-open-pharmacy'))
    expect(onOpenPharmacy).toHaveBeenCalledTimes(1)
  })

  it('renders nothing when the visit has no RX items', async () => {
    const screen = await render(<VisitPrescription visit={newVisit('v2', 'p1', '2026-02-01T09:00:00Z')} patient={patient} onDispatch={jest.fn()} />)
    expect(screen.toJSON()).toBeNull()
  })
})
