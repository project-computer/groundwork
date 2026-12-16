import { fireEvent, render, waitFor } from '@testing-library/react-native'
import { Text } from 'react-native'
import { createEmptyClinicState, type Appointment, type ClinicState, type PersistencePort } from '@groundwork/clinic-core'
import { AppointmentDetails } from '../appointment-details'
import { createMemoryPersistence, createMemoryTokenStore, memoryReducerPorts } from '../../../platform/memory'
import { MobileStoreProvider, useMobileStore, type MobileStoreDeps } from '../../../store/mobile-store'

const StoreProbe = () => {
  const { hydrated, store } = useMobileStore()
  return <Text testID="store-probe">{`${hydrated}:${store.data.clinic.name}`}</Text>
}

const VET = 'Dr. Pim Chaiyasit'
const DAY = '2026-12-16'

const appointmentA1: Appointment = {
  id: 'a1',
  patientId: 'p1',
  startsAt: `${DAY}T10:00:00+07:00`,
  durationMin: 30,
  reason: 'Annual vaccination',
  vetName: VET,
  status: 'booked',
  version: 2,
}

const appointmentA2: Appointment = {
  id: 'a2',
  patientId: 'p2',
  startsAt: `${DAY}T11:00:00+07:00`,
  durationMin: 30,
  reason: 'Dental check',
  vetName: VET,
  status: 'booked',
  version: 1,
}

const seededState = (patch: Partial<ClinicState> = {}): ClinicState => ({
  ...createEmptyClinicState(() => 'clinic-1'),
  clinic: { id: 'clinic-1', name: 'Test Clinic', timezone: 'Asia/Bangkok', currency: 'THB', setupComplete: true },
  owners: [
    { id: 'o1', name: 'Ann Lee', phone: '081', version: 1 },
    { id: 'o2', name: 'Boram Kim', phone: '082', version: 1 },
  ],
  patients: [
    { id: 'p1', ownerId: 'o1', mrn: 'PT-2026-0001', name: 'Milo', species: 'Dog', breed: '', sex: 'Male', birthDate: '2024-01-01', allergies: [], medicalAlerts: [], version: 1 },
    { id: 'p2', ownerId: 'o2', mrn: 'PT-2026-0002', name: 'Luna', species: 'Cat', breed: '', sex: 'Female', birthDate: '2023-05-01', allergies: [], medicalAlerts: [], version: 1 },
  ],
  audit: [
    {
      id: 'audit-1',
      occurredAt: '2026-12-10T02:00:00.000Z',
      action: 'appointment.book',
      entityType: 'appointment',
      entityId: 'a1',
      summary: 'Booked earlier.',
    },
  ],
  ...patch,
})

const offlineDeps = (persistence: PersistencePort<ClinicState>): MobileStoreDeps => ({
  persistence,
  transport: {
    pullDocument: async () => ({ ok: false, reason: 'network' }),
    pushDocument: async () => ({ ok: false, reason: 'network' }),
  },
  tokenStore: createMemoryTokenStore(),
  reducerPorts: memoryReducerPorts,
  reachability: { isOnline: () => false },
})

const renderDetails = async (initial: ClinicState, appointmentId = 'a1') => {
  const persistence = createMemoryPersistence<ClinicState>(initial)
  const onBack = jest.fn()
  const screen = await render(
    <MobileStoreProvider deps={offlineDeps(persistence)}>
      <StoreProbe />
      <AppointmentDetails appointmentId={appointmentId} onBack={onBack} />
    </MobileStoreProvider>,
  )
  await waitFor(() => expect(screen.getByTestId('store-probe').props.children).toMatch(/^true:/))
  return { persistence, screen, onBack }
}

describe('AppointmentDetails (mobile reschedule)', () => {
  it('shows the Appointment details and reschedules it keeping identity and history', async () => {
    const { persistence, screen } = await renderDetails(seededState({ appointments: [appointmentA1] }))

    expect(screen.getByTestId('appointment-details-title').props.children).toBe('Milo')
    expect(screen.getByText(/Annual vaccination/)).toBeTruthy()
    expect(screen.getByText(new RegExp(VET))).toBeTruthy()

    await fireEvent.press(screen.getByTestId('appointment-reschedule'))
    expect(screen.getByTestId('booking-date').props.value).toBe(DAY)
    expect(screen.getByTestId('booking-time').props.value).toBe('10:00')
    expect(screen.getByTestId('booking-selected-patient').props.children).toContain('Milo')

    await fireEvent.changeText(screen.getByTestId('booking-date'), '2026-12-17')
    await fireEvent.changeText(screen.getByTestId('booking-time'), '11:30')
    await fireEvent.press(screen.getByTestId('booking-submit'))

    // Back on the details, now showing the new slot.
    expect(screen.getByTestId('appointment-reschedule')).toBeTruthy()
    expect(screen.getByText(/17 Dec 2026/)).toBeTruthy()
    await waitFor(() =>
      expect(persistence.snapshot()?.appointments.find((row) => row.id === 'a1')?.startsAt).toBe('2026-12-17T11:30:00+07:00'),
    )
    const saved = persistence.snapshot()
    expect(saved?.appointments[0]).toMatchObject({
      id: 'a1',
      patientId: 'p1',
      startsAt: '2026-12-17T11:30:00+07:00',
      durationMin: 30,
      reason: 'Annual vaccination',
      vetName: VET,
      status: 'booked',
      version: 3,
    })
    // History preserved: the seeded book audit remains, reschedule appended.
    expect(saved?.audit.map((event) => event.action)).toEqual(['appointment.reschedule', 'appointment.book'])
    expect(saved?.audit[1]).toMatchObject({ id: 'audit-1', entityId: 'a1' })
  })

  it('warns before rescheduling onto a clash and re-arms after Change time', async () => {
    const { persistence, screen } = await renderDetails(seededState({ appointments: [appointmentA1, appointmentA2] }))

    await fireEvent.press(screen.getByTestId('appointment-reschedule'))
    await fireEvent.changeText(screen.getByTestId('booking-time'), '11:00')
    await fireEvent.press(screen.getByTestId('booking-submit'))

    expect(screen.getByText('That time is already booked')).toBeTruthy()
    expect(screen.getByText(/Reschedule anyway/)).toBeTruthy()
    expect(persistence.snapshot()?.appointments.find((row) => row.id === 'a1')?.startsAt).toBe(`${DAY}T10:00:00+07:00`)

    await fireEvent.press(screen.getByTestId('clash-change-time'))
    await fireEvent.changeText(screen.getByTestId('booking-time'), '11:15')
    await fireEvent.press(screen.getByTestId('booking-submit'))
    // Re-armed: still warned, still unsaved.
    expect(screen.getByTestId('clash-book-anyway')).toBeTruthy()
    expect(persistence.snapshot()?.appointments.find((row) => row.id === 'a1')?.startsAt).toBe(`${DAY}T10:00:00+07:00`)

    await fireEvent.press(screen.getByTestId('clash-book-anyway'))
    await waitFor(() =>
      expect(persistence.snapshot()?.appointments.find((row) => row.id === 'a1')?.startsAt).toBe(`${DAY}T11:15:00+07:00`),
    )
    const saved = persistence.snapshot()
    expect(saved?.appointments.find((row) => row.id === 'a2')).toMatchObject({ startsAt: `${DAY}T11:00:00+07:00`, patientId: 'p2' })
    expect(saved?.appointments.find((row) => row.id === 'a1')).toMatchObject({ patientId: 'p1', reason: 'Annual vaccination' })
  })

  it('offers no reschedule for a completed Appointment and reports an unknown id', async () => {
    const completed = await renderDetails(seededState({ appointments: [{ ...appointmentA1, status: 'completed' }] }))
    expect(completed.screen.queryByTestId('appointment-reschedule')).toBeNull()
    expect(completed.screen.getByText(/completed/)).toBeTruthy()
    await fireEvent.press(completed.screen.getByTestId('appointment-back'))
    expect(completed.onBack).toHaveBeenCalledTimes(1)
    await completed.screen.unmount()

    const missing = await renderDetails(seededState(), 'no-such-appointment')
    expect(missing.screen.getByText('Appointment not found')).toBeTruthy()
  })
})
