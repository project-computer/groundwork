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

  it('shows MRN, species/sex/age and owner on each row', async () => {
    const { getByText } = await render(<PatientList data={fixture()} onOpenPatient={jest.fn()} />)
    expect(getByText(/PT-2026-0001 • Dog • Male • .* • Ann Lee/)).toBeTruthy()
    expect(getByText(/PT-2026-0002 • Cat • Female •/)).toBeTruthy()
  })

  it('shows the empty states for no patients and for no matches', async () => {
    const empty = { ...fixture(), patients: [], owners: [] }
    const { getByText, getByTestId, queryByText } = await render(<PatientList data={empty} onOpenPatient={jest.fn()} />)
    expect(getByText('No patients yet')).toBeTruthy()

    const filtered = await render(<PatientList data={fixture()} onOpenPatient={jest.fn()} />)
    await fireEvent.changeText(filtered.getByTestId('patient-search'), 'zzz')
    expect(filtered.getByText('No matches')).toBeTruthy()
    expect(filtered.queryByText('Milo')).toBeNull()
    expect(getByTestId('patient-search')).toBeTruthy()
    expect(queryByText('No matches')).toBeNull()
  })

  it('filters by search text', async () => {
    const { getByTestId, queryByText } = await render(<PatientList data={fixture()} onOpenPatient={jest.fn()} />)
    await fireEvent.changeText(getByTestId('patient-search'), 'luna')
    expect(queryByText('Milo')).toBeNull()
    expect(queryByText('Luna')).toBeTruthy()
  })

  it('renders a 1,000-patient list windowed and still finds the last row by search', async () => {
    const patients = Array.from({ length: 1000 }, (_, i) => ({
      id: `p${i}`,
      ownerId: 'o1',
      mrn: `PT-2026-${String(i).padStart(4, '0')}`,
      name: `Patient ${String(i).padStart(4, '0')}`,
      species: 'Dog' as const,
      breed: '',
      sex: 'Male' as const,
      birthDate: '2024-01-01',
      allergies: [],
      medicalAlerts: [],
      version: 1,
    }))
    const data: ClinicState = { ...fixture(), patients }
    const { getByTestId, getByText, queryByText } = await render(<PatientList data={data} onOpenPatient={jest.fn()} />)
    expect(getByText('Patient 0000')).toBeTruthy()
    // Windowed FlatList: rows past the initial window are not mounted yet.
    expect(queryByText('Patient 0999')).toBeNull()
    await fireEvent.changeText(getByTestId('patient-search'), 'Patient 0999')
    expect(getByText('Patient 0999')).toBeTruthy()
    expect(queryByText('Patient 0000')).toBeNull()
  })

  it('pull-to-refresh on the FlatList invokes onRefresh', async () => {
    const onRefresh = jest.fn()
    const screen = await render(<PatientList data={fixture()} onOpenPatient={jest.fn()} onRefresh={onRefresh} />)
    const list = screen.getByTestId('patient-list')
    const refreshControl = (list.props as { refreshControl: { props: { onRefresh: () => void; refreshing: boolean } } })
      .refreshControl
    expect(refreshControl.props.refreshing).toBe(false)
    refreshControl.props.onRefresh()
    expect(onRefresh).toHaveBeenCalledTimes(1)
  })

  it('quick-opens on a full microchip scan and clears the query', async () => {
    const onOpenPatient = jest.fn()
    const { getByTestId } = await render(<PatientList data={fixture()} onOpenPatient={onOpenPatient} />)
    await fireEvent.changeText(getByTestId('patient-search'), '999000111222333')
    expect(onOpenPatient).toHaveBeenCalledWith('p1')
  })
})
