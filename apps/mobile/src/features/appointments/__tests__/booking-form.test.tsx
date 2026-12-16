import { fireEvent, render, waitFor } from '@testing-library/react-native'
import { Text } from 'react-native'
import { createEmptyClinicState, type Appointment, type ClinicState, type PersistencePort } from '@groundwork/clinic-core'
import { apptDay, clinicTodayKey } from '@groundwork/clinic-core/lib/schedule'
import { BookingForm, type BookingFormProps } from '../booking-form'
import { createMemoryPersistence, createMemoryTokenStore, memoryReducerPorts } from '../../../platform/memory'
import { MobileStoreProvider, useMobileStore, type MobileStoreDeps } from '../../../store/mobile-store'

/** Reads the live store so tests can wait for hydration and observe the
 * appointments the real reducer produced (register-patient-test pattern). */
const StoreProbe = () => {
  const { hydrated, store } = useMobileStore()
  const appointments = store.data.appointments.map((appointment) => `${appointment.id}@${appointment.startsAt}`).join(',')
  return (
    <Text testID="store-probe">
      {`${hydrated}:${store.data.clinic.name}:${appointments}`}
    </Text>
  )
}

const VET = 'Dr. Pim Chaiyasit'
const DAY = '2026-12-16'

const existingAppointment: Appointment = {
  id: 'a1',
  patientId: 'p1',
  startsAt: `${DAY}T10:00:00+07:00`,
  durationMin: 30,
  reason: 'Annual vaccination',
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

const renderBooking = async (initial: ClinicState, props: Partial<BookingFormProps> = {}) => {
  const persistence = createMemoryPersistence<ClinicState>(initial)
  const onDone = jest.fn()
  const onCancel = jest.fn()
  const screen = await render(
    <MobileStoreProvider deps={offlineDeps(persistence)}>
      <StoreProbe />
      <BookingForm mode="book" onDone={onDone} onCancel={onCancel} {...props} />
    </MobileStoreProvider>,
  )
  await waitFor(() => expect(screen.getByTestId('store-probe').props.children).toMatch(/^true:/))
  return { persistence, screen, onDone, onCancel }
}

const pickPatient = async (screen: Awaited<ReturnType<typeof renderBooking>>['screen'], query: string, patientId: string): Promise<void> => {
  await fireEvent.changeText(screen.getByTestId('booking-patient-search'), query)
  await fireEvent.press(screen.getByTestId(`booking-patient-option-${patientId}`))
}

describe('BookingForm (mobile bookAppointment)', () => {
  it('books offline through the patient search and the Appointment lands on today', async () => {
    const { persistence, screen, onDone } = await renderBooking(seededState())
    const today = clinicTodayKey()

    await fireEvent.changeText(screen.getByTestId('booking-patient-search'), 'Milo')
    expect(screen.getByTestId('booking-patient-option-p1')).toBeTruthy()
    expect(screen.queryByTestId('booking-patient-option-p2')).toBeNull()
    await fireEvent.press(screen.getByTestId('booking-patient-option-p1'))
    expect(screen.getByTestId('booking-selected-patient').props.children).toContain('Milo')

    await fireEvent.changeText(screen.getByTestId('booking-date'), today)
    await fireEvent.changeText(screen.getByTestId('booking-time'), '09:00')
    await fireEvent.press(screen.getByTestId('booking-duration-45'))
    await fireEvent.changeText(screen.getByTestId('booking-vet'), VET)
    await fireEvent.changeText(screen.getByTestId('booking-notes'), 'Nail trim')
    await fireEvent.press(screen.getByTestId('booking-submit'))

    expect(onDone).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(persistence.snapshot()?.appointments).toHaveLength(1))
    const saved = persistence.snapshot()
    expect(saved?.appointments[0]).toMatchObject({
      patientId: 'p1',
      startsAt: `${today}T09:00:00+07:00`,
      durationMin: 45,
      reason: 'Nail trim',
      vetName: VET,
      status: 'booked',
      version: 1,
    })
    // The Today board filter (apptDay === clinicTodayKey) includes it.
    expect(apptDay(saved?.appointments[0].startsAt as string)).toBe(today)
    expect(saved?.audit.map((event) => event.action)).toEqual(['appointment.book'])
  })

  it('requires a patient and a well-formed date and time before saving', async () => {
    const { persistence, screen, onDone } = await renderBooking(seededState())

    await fireEvent.press(screen.getByTestId('booking-submit'))
    expect(screen.getByTestId('booking-error').props.children).toBe('Choose a patient, a date and a time.')

    await pickPatient(screen, 'Milo', 'p1')
    await fireEvent.changeText(screen.getByTestId('booking-date'), DAY)
    await fireEvent.changeText(screen.getByTestId('booking-time'), '25:99')
    await fireEvent.press(screen.getByTestId('booking-submit'))
    expect(screen.getByTestId('booking-error').props.children).toBe('Give the appointment a valid date and time.')
    expect(onDone).not.toHaveBeenCalled()
    expect(persistence.snapshot()?.appointments).toHaveLength(0)
  })

  it('warns on a clash without blocking: Book anyway saves the double-booking (ADR-0013)', async () => {
    const { persistence, screen, onDone } = await renderBooking(seededState({ appointments: [existingAppointment] }))

    await pickPatient(screen, 'Luna', 'p2')
    await fireEvent.changeText(screen.getByTestId('booking-date'), DAY)
    await fireEvent.changeText(screen.getByTestId('booking-time'), '10:00')
    await fireEvent.changeText(screen.getByTestId('booking-vet'), VET)
    await fireEvent.changeText(screen.getByTestId('booking-notes'), 'Recheck')
    await fireEvent.press(screen.getByTestId('booking-submit'))

    // Nothing saved yet: the clash sheet is showing instead.
    expect(screen.getByText('That time is already booked')).toBeTruthy()
    expect(screen.getByTestId('clash-warning').props.children.join('')).toMatch(/Dr\. Pim Chaiyasit is already booked at/)
    expect(onDone).not.toHaveBeenCalled()
    expect(persistence.snapshot()?.appointments).toHaveLength(1)

    await fireEvent.press(screen.getByTestId('clash-book-anyway'))
    expect(onDone).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(persistence.snapshot()?.appointments).toHaveLength(2))
    const saved = persistence.snapshot()
    expect(saved?.appointments[1]).toMatchObject({ patientId: 'p2', startsAt: `${DAY}T10:00:00+07:00`, vetName: VET, reason: 'Recheck', status: 'booked' })
    expect(saved?.appointments[0]).toMatchObject({ id: 'a1', patientId: 'p1' })
  })

  it('re-arms the clash warning when the time changes after Change time', async () => {
    const { persistence, screen, onDone } = await renderBooking(seededState({ appointments: [existingAppointment] }))

    await pickPatient(screen, 'Luna', 'p2')
    await fireEvent.changeText(screen.getByTestId('booking-date'), DAY)
    await fireEvent.changeText(screen.getByTestId('booking-time'), '10:00')
    await fireEvent.changeText(screen.getByTestId('booking-vet'), VET)
    await fireEvent.press(screen.getByTestId('booking-submit'))
    expect(screen.getByTestId('clash-book-anyway')).toBeTruthy()

    await fireEvent.press(screen.getByTestId('clash-change-time'))
    expect(onDone).not.toHaveBeenCalled()
    expect(persistence.snapshot()?.appointments).toHaveLength(1)

    // A new (still clashing) slot: the old acknowledgement must not carry.
    await fireEvent.changeText(screen.getByTestId('booking-time'), '10:15')
    await fireEvent.press(screen.getByTestId('booking-submit'))
    expect(onDone).not.toHaveBeenCalled()
    expect(persistence.snapshot()?.appointments).toHaveLength(1)
    expect(screen.getByTestId('clash-book-anyway')).toBeTruthy()

    await fireEvent.press(screen.getByTestId('clash-book-anyway'))
    await waitFor(() => expect(persistence.snapshot()?.appointments).toHaveLength(2))
    expect(persistence.snapshot()?.appointments[1]).toMatchObject({ patientId: 'p2', startsAt: `${DAY}T10:15:00+07:00` })
  })

  it('never clashes an unassigned veterinarian, even at an occupied time', async () => {
    const { persistence, screen, onDone } = await renderBooking(seededState({ appointments: [existingAppointment] }))

    await pickPatient(screen, 'Luna', 'p2')
    await fireEvent.changeText(screen.getByTestId('booking-date'), DAY)
    await fireEvent.changeText(screen.getByTestId('booking-time'), '10:00')
    await fireEvent.press(screen.getByTestId('booking-submit'))

    expect(onDone).toHaveBeenCalledTimes(1)
    expect(screen.queryByTestId('clash-book-anyway')).toBeNull()
    await waitFor(() => expect(persistence.snapshot()?.appointments).toHaveLength(2))
    expect(persistence.snapshot()?.appointments[1]).toMatchObject({ patientId: 'p2', vetName: '', reason: 'Consultation' })
  })
})
