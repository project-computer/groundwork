import { fireEvent, render, waitFor } from '@testing-library/react-native'
import { createEmptyClinicState, type ClinicState } from '@groundwork/clinic-core'
import { clinicTodayKey } from '@groundwork/clinic-core/lib/schedule'
import AppointmentsScreen from '../index'
import AppointmentDetailsScreen from '../[id]'
import NewAppointmentScreen from '../new'
import { createMemoryPersistence, createMemoryTokenStore, memoryReducerPorts } from '../../../../src/platform/memory'
import { MobileStoreProvider, type MobileStoreDeps } from '../../../../src/store/mobile-store'

let mockParams: { id?: string } = {}
const mockBack = jest.fn()
const mockPush = jest.fn()

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => mockParams,
  useRouter: () => ({ back: mockBack, push: mockPush }),
}))

const fixtureState = (): ClinicState => ({
  ...createEmptyClinicState(() => 'clinic-1'),
  clinic: { id: 'clinic-1', name: 'Test Clinic', timezone: 'Asia/Bangkok', currency: 'THB', setupComplete: true },
  owners: [{ id: 'o1', name: 'Ann Lee', phone: '081', version: 1 }],
  patients: [
    { id: 'p1', ownerId: 'o1', mrn: 'PT-2026-0001', name: 'Milo', species: 'Dog', breed: '', sex: 'Male', birthDate: '2024-01-01', allergies: [], medicalAlerts: [], version: 1 },
  ],
  appointments: [
    {
      id: 'a1',
      patientId: 'p1',
      startsAt: `${clinicTodayKey()}T10:00:00+07:00`,
      durationMin: 30,
      reason: 'Annual vaccination',
      vetName: 'Dr. Pim Chaiyasit',
      status: 'booked',
      version: 1,
    },
  ],
})

const renderWithStore = async (screen: React.ReactElement) => {
  const deps: MobileStoreDeps = {
    persistence: createMemoryPersistence<ClinicState>(fixtureState()),
    transport: {
      pullDocument: async () => ({ ok: false, reason: 'network' }),
      pushDocument: async () => ({ ok: false, reason: 'network' }),
    },
    tokenStore: createMemoryTokenStore(),
    reducerPorts: memoryReducerPorts,
    reachability: { isOnline: () => false },
  }
  return render(<MobileStoreProvider deps={deps}>{screen}</MobileStoreProvider>)
}

describe('appointment routes (W4 stack)', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    mockParams = {}
  })

  it('opens the booking modal and the Appointment details from the list', async () => {
    const { getByTestId, getByText } = await renderWithStore(<AppointmentsScreen />)
    await waitFor(() => expect(getByTestId('appointment-row-a1')).toBeTruthy())
    expect(getByText(/Milo/)).toBeTruthy()

    await fireEvent.press(getByTestId('appointment-row-a1'))
    expect(mockPush).toHaveBeenCalledWith('/(tabs)/appointments/a1')

    await fireEvent.press(getByTestId('book-appointment-open'))
    expect(mockPush).toHaveBeenCalledWith('/(tabs)/appointments/new')
  })

  it('renders the details route for its id param and goes back on demand', async () => {
    mockParams = { id: 'a1' }
    const { getByTestId, getByText } = await renderWithStore(<AppointmentDetailsScreen />)
    await waitFor(() => expect(getByText('Milo')).toBeTruthy())
    expect(getByTestId('appointment-reschedule')).toBeTruthy()

    await fireEvent.press(getByTestId('appointment-back'))
    expect(mockBack).toHaveBeenCalledTimes(1)
  })

  it('renders the booking modal route with the patient search', async () => {
    const { getByTestId } = await renderWithStore(<NewAppointmentScreen />)
    await waitFor(() => expect(getByTestId('booking-patient-search')).toBeTruthy())
    expect(getByTestId('booking-submit')).toBeTruthy()
  })
})
