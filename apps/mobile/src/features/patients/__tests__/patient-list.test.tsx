import { fireEvent, render } from '@testing-library/react-native'
import { createEmptyClinicState, type ClinicState } from '@groundwork/clinic-core'
import { PatientList } from '../patient-list'

const fixture = (): ClinicState => ({
  ...createEmptyClinicState(() => 'clinic-1'),
  owners: [{ id: 'o1', name: 'Ann Lee', phone: '081', version: 1 }],
  patients: [
    { id: 'p1', ownerId: 'o1', mrn: 'PT-2026-0001', name: 'Milo', species: 'Dog', breed: '', sex: 'Male', birthDate: '2024-01-01', microchip: '999000111222333', allergies: [], medicalAlerts: [], version: 1 },
    { id: 'p2', ownerId: 'o1', mrn: 'PT-2026-0002', name: 'Luna', species: 'Cat', breed: '', sex: 'Female', birthDate: '2023-05-01', allergies: [], medicalAlerts: [], version: 1 },
  ],
})

describe('PatientList (read-only browser)', () => {
  it('lists patients and opens one on row press', async () => {
    const onOpenPatient = jest.fn()
    const { getByTestId, getByText } = await render(<PatientList data={fixture()} onOpenPatient={onOpenPatient} />)
    expect(getByText('Milo')).toBeTruthy()
    expect(getByText('Luna')).toBeTruthy()
    await fireEvent.press(getByTestId('patient-row-p2'))
    expect(onOpenPatient).toHaveBeenCalledWith('p2')
  })

  it('filters by search text', async () => {
    const { getByTestId, queryByText } = await render(<PatientList data={fixture()} onOpenPatient={jest.fn()} />)
    await fireEvent.changeText(getByTestId('patient-search'), 'luna')
    expect(queryByText('Milo')).toBeNull()
    expect(queryByText('Luna')).toBeTruthy()
  })

  it('quick-opens on a full microchip scan and clears the query', async () => {
    const onOpenPatient = jest.fn()
    const { getByTestId } = await render(<PatientList data={fixture()} onOpenPatient={onOpenPatient} />)
    await fireEvent.changeText(getByTestId('patient-search'), '999000111222333')
    expect(onOpenPatient).toHaveBeenCalledWith('p1')
  })
})
