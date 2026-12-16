import { fireEvent, render, waitFor } from '@testing-library/react-native'
import { createEmptyClinicState, type Appointment, type ClinicState } from '@groundwork/clinic-core'
import { shiftDays } from '@groundwork/clinic-core/lib/format'
import { clinicTodayKey } from '@groundwork/clinic-core/lib/schedule'
import AppointmentsScreen from '../appointments'
import { createMemoryPersistence, createMemoryTokenStore, memoryReducerPorts } from '../../../src/platform/memory'
import { MobileStoreProvider, type MobileStoreDeps } from '../../../src/store/mobile-store'

const mockPush = jest.fn()

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush }),
}))

const appt = (overrides: Partial<Appointment> & { id: string }): Appointment => ({
  patientId: 'p1',
  startsAt: '2026-12-13T09:00:00+07:00',
  durationMin: 30,
  reason: 'Check-up',
  vetName: '',
  status: 'booked',
  version: 1,
  ...overrides,
})

const renderWithStore = async (initial: ClinicState) => {
  const deps: MobileStoreDeps = {
    persistence: createMemoryPersistence<ClinicState>(initial),
    transport: {
      pullDocument: async () => ({ ok: false, reason: 'network' }),
      pushDocument: async () => ({ ok: false, reason: 'network' }),
    },
    tokenStore: createMemoryTokenStore(),
    reducerPorts: memoryReducerPorts,
    reachability: { isOnline: () => false },
  }
  return render(
    <MobileStoreProvider deps={deps}>
      <AppointmentsScreen />
    </MobileStoreProvider>,
  )
}

describe('appointments route month calendar', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('tapping a month day selects it and New appointment opens booking with that date', async () => {
    const today = clinicTodayKey()
    const tomorrow = shiftDays(today, 1)
    const initial: ClinicState = {
      ...createEmptyClinicState(() => 'clinic-1'),
      clinic: { id: 'clinic-1', name: 'Test Clinic', timezone: 'Asia/Bangkok', currency: 'THB', setupComplete: true },
      owners: [{ id: 'o1', name: 'Ann Lee', phone: '081', version: 1 }],
      patients: [
        { id: 'p1', ownerId: 'o1', mrn: 'PT-2026-0001', name: 'Milo', species: 'Dog', breed: '', sex: 'Male', birthDate: '2024-01-01', allergies: [], medicalAlerts: [], version: 1 },
      ],
      appointments: [
        appt({ id: 'a-today', startsAt: `${today}T09:00:00+07:00` }),
        appt({ id: 'a-tomorrow', startsAt: `${tomorrow}T11:00:00+07:00`, reason: 'Dental' }),
      ],
    }

    const screen = await renderWithStore(initial)
    await waitFor(() => expect(screen.getByTestId('appointment-row-a-today')).toBeTruthy())

    await fireEvent.press(screen.getByTestId(`month-day-${tomorrow}`))
    await waitFor(() => expect(screen.getByTestId('appointment-row-a-tomorrow')).toBeTruthy())
    expect(screen.queryByTestId('appointment-row-a-today')).toBeNull()

    await fireEvent.press(screen.getByTestId('month-new-appointment'))
    expect(mockPush).toHaveBeenCalledWith(`/(tabs)/appointments/new?date=${tomorrow}`)
  })
})
