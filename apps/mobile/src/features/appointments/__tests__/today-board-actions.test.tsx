import { fireEvent, render, waitFor } from '@testing-library/react-native'
import { Pressable, Text } from 'react-native'
import { createEmptyClinicState, type Appointment, type ClinicState } from '@groundwork/clinic-core'
import { clinicTodayKey } from '@groundwork/clinic-core/lib/schedule'
import { activateLocale } from '../../../lib/i18n'
import { createMemoryHaptics, createMemoryPersistence, createMemoryTokenStore, memoryReducerPorts } from '../../../platform/memory'
import { MobileStoreProvider, useMobileStore, type MobileStoreDeps } from '../../../store/mobile-store'
import { ActionableAppointmentRow, legalAppointmentActions } from '../appointment-actions'
import { DayBoard } from '../day-board'
import { useAppointmentActions, type AppointmentActionHandlers } from '../today-actions'

const TODAY = clinicTodayKey()

const appt = (overrides: Partial<Appointment> & { id: string }): Appointment => ({
  patientId: 'p1',
  startsAt: `${TODAY}T09:00:00+07:00`,
  durationMin: 30,
  reason: 'Check-up',
  vetName: '',
  status: 'booked',
  version: 1,
  ...overrides,
})

const seededState = (appointments: Appointment[]): ClinicState => ({
  ...createEmptyClinicState(() => 'clinic-1'),
  clinic: { id: 'clinic-1', name: 'Test Clinic', timezone: 'Asia/Bangkok', currency: 'THB', setupComplete: true },
  owners: [{ id: 'o1', name: 'Ann Lee', phone: '081', version: 1 }],
  patients: [
    { id: 'p1', ownerId: 'o1', mrn: 'PT-2026-0001', name: 'Milo', species: 'Dog', breed: '', sex: 'Male', birthDate: '2024-01-01', allergies: [], medicalAlerts: [], version: 1 },
    { id: 'p2', ownerId: 'o1', mrn: 'PT-2026-0002', name: 'Luna', species: 'Cat', breed: '', sex: 'Female', birthDate: '2023-05-01', allergies: [], medicalAlerts: [], version: 1 },
  ],
  appointments,
})

const mockHandlers = (): AppointmentActionHandlers => ({
  onCheckIn: jest.fn(() => null),
  onStartVisit: jest.fn(() => null),
  onComplete: jest.fn(() => null),
  onEndAppointment: jest.fn(() => null),
  onWalkIn: jest.fn(() => null),
})

const PATIENT_MISSING = 'That patient no longer exists — the visit cannot start.'

describe('legalAppointmentActions (mirrors the reducer transition table)', () => {
  it('offers only the legal transitions per status', () => {
    expect(legalAppointmentActions('booked')).toEqual(['check_in', 'start_visit', 'no_show', 'cancel'])
    expect(legalAppointmentActions('checked_in')).toEqual(['start_visit', 'no_show', 'cancel'])
    expect(legalAppointmentActions('in_consult')).toEqual(['complete', 'cancel'])
    expect(legalAppointmentActions('completed')).toEqual([])
    expect(legalAppointmentActions('cancelled')).toEqual([])
    expect(legalAppointmentActions('no_show')).toEqual([])
    expect(legalAppointmentActions('whatever')).toEqual([])
  })
})

describe('ActionableAppointmentRow buttons (pure handlers)', () => {
  afterEach(() => {
    activateLocale('en')
  })

  it('shows check-in/start/no-show/cancel for a booked Appointment and calls handlers', async () => {
    const handlers = mockHandlers()
    const screen = await render(
      <ActionableAppointmentRow appointment={appt({ id: 'a1' })} patientName="Milo" handlers={handlers} actionTestIdPrefix="appointment" />,
    )
    expect(screen.getByTestId('appointment-a1-check-in')).toBeTruthy()
    expect(screen.getByTestId('appointment-a1-start-visit')).toBeTruthy()
    expect(screen.getByTestId('appointment-a1-no-show')).toBeTruthy()
    expect(screen.getByTestId('appointment-a1-cancel')).toBeTruthy()
    expect(screen.queryByTestId('appointment-a1-complete')).toBeNull()

    await fireEvent.press(screen.getByTestId('appointment-a1-check-in'))
    expect(handlers.onCheckIn).toHaveBeenCalledWith('a1')
    await fireEvent.press(screen.getByTestId('appointment-a1-start-visit'))
    expect(handlers.onStartVisit).toHaveBeenCalledWith('a1')
  })

  it('asks before cancel/no-show: keep does nothing, confirm ends with the status', async () => {
    const handlers = mockHandlers()
    const screen = await render(
      <ActionableAppointmentRow appointment={appt({ id: 'a1' })} patientName="Milo" handlers={handlers} actionTestIdPrefix="appointment" />,
    )

    await fireEvent.press(screen.getByTestId('appointment-a1-no-show'))
    expect(screen.getByText('Mark as no-show?')).toBeTruthy()
    await fireEvent.press(screen.getByTestId('appointment-a1-keep'))
    expect(handlers.onEndAppointment).not.toHaveBeenCalled()

    await fireEvent.press(screen.getByTestId('appointment-a1-cancel'))
    expect(screen.getByText('Cancel this appointment?')).toBeTruthy()
    await fireEvent.press(screen.getByTestId('appointment-a1-confirm-end'))
    expect(handlers.onEndAppointment).toHaveBeenCalledWith('a1', 'cancelled')
  })

  it('offers no actions for a completed Appointment', async () => {
    const handlers = mockHandlers()
    const screen = await render(
      <ActionableAppointmentRow appointment={appt({ id: 'a1', status: 'completed' })} patientName="Milo" handlers={handlers} actionTestIdPrefix="appointment" />,
    )
    expect(screen.queryByTestId('appointment-a1-check-in')).toBeNull()
    expect(screen.queryByTestId('appointment-a1-start-visit')).toBeNull()
    expect(screen.queryByTestId('appointment-a1-complete')).toBeNull()
    expect(screen.queryByTestId('appointment-a1-cancel')).toBeNull()
    expect(screen.queryByTestId('appointment-a1-no-show')).toBeNull()
  })

  it('shows the refusal message a handler returns', async () => {
    const handlers = mockHandlers()
    handlers.onCheckIn = jest.fn(() => 'This appointment cannot move to that status.')
    const screen = await render(
      <ActionableAppointmentRow appointment={appt({ id: 'a1' })} patientName="Milo" handlers={handlers} actionTestIdPrefix="appointment" />,
    )
    await fireEvent.press(screen.getByTestId('appointment-a1-check-in'))
    expect(screen.getByTestId('appointment-a1-action-error').props.children).toBe('This appointment cannot move to that status.')
  })

  it('localizes the action buttons in Thai', async () => {
    activateLocale('th')
    const handlers = mockHandlers()
    const screen = await render(
      <ActionableAppointmentRow appointment={appt({ id: 'a1' })} patientName="Milo" handlers={handlers} actionTestIdPrefix="appointment" />,
    )
    expect(screen.getAllByText('เช็คอิน').length).toBeGreaterThan(0)
    expect(screen.getAllByText('เริ่มการรักษา').length).toBeGreaterThan(0)
  })
})

const DispatchProbe = () => {
  const { store, dispatch } = useMobileStore()
  return (
    <>
      <Text testID="rejection-probe">{store.session.lastRejection?.code ?? ''}</Text>
      <Text testID="hydrated-probe">{String(store.data.clinic.name.length > 0)}</Text>
      <Pressable testID="probe-check-in" accessibilityRole="button" onPress={() => dispatch({ type: 'setAppointmentStatus', id: 'a1', status: 'checked_in' })}>
        <Text>probe check-in</Text>
      </Pressable>
    </>
  )
}

const BoardHarness = ({ onOpenVisit, staticData }: { onOpenVisit: (patientId: string, visitId: string) => void; staticData?: ClinicState }) => {
  const { store } = useMobileStore()
  const handlers = useAppointmentActions({ onOpenVisit })
  return <DayBoard data={staticData ?? store.data} today={TODAY} actionHandlers={handlers} />
}

const renderBoard = async (initial: ClinicState, opts: { staticData?: ClinicState } = {}) => {
  const persistence = createMemoryPersistence<ClinicState>(initial)
  const haptics = createMemoryHaptics()
  const onOpenVisit = jest.fn()
  const deps: MobileStoreDeps = {
    persistence,
    transport: {
      pullDocument: async () => ({ ok: false, reason: 'network' }),
      pushDocument: async () => ({ ok: false, reason: 'network' }),
    },
    tokenStore: createMemoryTokenStore(),
    reducerPorts: memoryReducerPorts,
    reachability: { isOnline: () => false },
    haptics,
  }
  const screen = await render(
    <MobileStoreProvider deps={deps}>
      <BoardHarness onOpenVisit={onOpenVisit} staticData={opts.staticData} />
      <DispatchProbe />
    </MobileStoreProvider>,
  )
  await waitFor(() => expect(screen.getByTestId('appointment-row-a1')).toBeTruthy())
  return { persistence, haptics, onOpenVisit, screen }
}

describe('Today board actions (real store)', () => {
  it('check-in moves a booked Appointment into the waiting queue with confirm haptics', async () => {
    const { persistence, haptics, screen } = await renderBoard(seededState([appt({ id: 'a1' })]))

    await fireEvent.press(screen.getByTestId('appointment-a1-check-in'))

    await waitFor(() =>
      expect(persistence.snapshot()?.appointments.find((row) => row.id === 'a1')?.status).toBe('checked_in'),
    )
    expect(haptics.calls).toEqual(['confirm'])
    expect(screen.getByTestId('queue-row-a1')).toBeTruthy()
    expect(screen.getByTestId('queue-a1-start-visit')).toBeTruthy()
    expect(screen.queryByTestId('appointment-a1-check-in')).toBeNull()
    expect(persistence.snapshot()?.audit[0]?.action).toBe('appointment.status')
    await screen.unmount()
  })

  it('start opens a Visit, moves the Appointment in_consult and navigates to the Visit route', async () => {
    const { persistence, haptics, onOpenVisit, screen } = await renderBoard(
      seededState([appt({ id: 'a1', status: 'checked_in' })]),
    )

    await fireEvent.press(screen.getByTestId('queue-a1-start-visit'))

    await waitFor(() => expect(onOpenVisit).toHaveBeenCalled())
    const [patientId, visitId] = onOpenVisit.mock.calls[0] as [string, string]
    expect(patientId).toBe('p1')
    await waitFor(() =>
      expect(persistence.snapshot()?.appointments.find((row) => row.id === 'a1')?.status).toBe('in_consult'),
    )
    const saved = persistence.snapshot()
    expect(saved?.visits).toHaveLength(1)
    expect(saved?.visits[0]).toMatchObject({ id: visitId, patientId: 'p1', appointmentId: 'a1' })
    expect(haptics.calls).toEqual(['confirm'])
    await screen.unmount()
  })

  it('complete closes an in-consult Appointment explicitly, leaving its Visit in place', async () => {
    const visit = {
      id: 'v1',
      patientId: 'p1',
      openedAt: `${TODAY}T09:05:00+07:00`,
      appointmentId: 'a1',
      cc: 'Cough',
      hx: '',
      pe: { weightKg: '', tempC: '', heartRate: '', respRate: '', notes: '' },
      assessment: { diagnoses: [], notes: '' },
      tx: { items: [] },
      rx: { items: [] },
      plan: { text: '', followUpDate: '' },
      version: 1,
    }
    const { persistence, screen } = await renderBoard({
      ...seededState([appt({ id: 'a1', status: 'in_consult' })]),
      visits: [visit],
    })

    expect(screen.getByTestId('appointment-a1-complete')).toBeTruthy()
    expect(screen.queryByTestId('appointment-a1-no-show')).toBeNull()
    await fireEvent.press(screen.getByTestId('appointment-a1-complete'))

    await waitFor(() =>
      expect(persistence.snapshot()?.appointments.find((row) => row.id === 'a1')?.status).toBe('completed'),
    )
    expect(persistence.snapshot()?.visits).toHaveLength(1)
    await screen.unmount()
  })

  it('cancel goes through confirmation and fires destructive haptics', async () => {
    const { persistence, haptics, screen } = await renderBoard(seededState([appt({ id: 'a1' })]))

    await fireEvent.press(screen.getByTestId('appointment-a1-cancel'))
    expect(screen.getByText('Cancel this appointment?')).toBeTruthy()
    expect(persistence.snapshot()?.appointments.find((row) => row.id === 'a1')?.status).toBe('booked')

    await fireEvent.press(screen.getByTestId('appointment-a1-confirm-end'))
    await waitFor(() =>
      expect(persistence.snapshot()?.appointments.find((row) => row.id === 'a1')?.status).toBe('cancelled'),
    )
    expect(haptics.calls).toEqual(['destructive'])
    await screen.unmount()
  })

  it('an illegal transition dispatched anyway is refused by the reducer and the race message is shown', async () => {
    const initial = seededState([appt({ id: 'a1' })])
    const { persistence, screen } = await renderBoard(initial, { staticData: initial })

    // Someone else checks the Appointment in first (store moves, static row does not).
    await fireEvent.press(screen.getByTestId('probe-check-in'))
    await waitFor(() =>
      expect(persistence.snapshot()?.appointments.find((row) => row.id === 'a1')?.status).toBe('checked_in'),
    )

    // The stale row still offers check-in; the press is refused with a message.
    await fireEvent.press(screen.getByTestId('appointment-a1-check-in'))
    expect(screen.getByTestId('appointment-a1-action-error').props.children).toBe('This appointment cannot move to that status.')
    expect(persistence.snapshot()?.appointments.find((row) => row.id === 'a1')?.status).toBe('checked_in')
    await screen.unmount()
  })

  it('a walk-in lands checked-in in the waiting queue with no calendar slot', async () => {
    const { persistence, haptics, screen } = await renderBoard(seededState([appt({ id: 'a1' })]))

    await fireEvent.press(screen.getByTestId('walk-in-open'))
    await fireEvent.press(screen.getByTestId('walk-in-add'))
    expect(screen.getByTestId('walk-in-error').props.children).toBe('Choose a patient for the walk-in.')

    await fireEvent.changeText(screen.getByTestId('walk-in-search'), 'Luna')
    await fireEvent.press(screen.getByTestId('walk-in-patient-option-p2'))
    await fireEvent.changeText(screen.getByTestId('walk-in-reason'), 'Nail trim')
    await fireEvent.press(screen.getByTestId('walk-in-add'))

    await waitFor(() => expect(persistence.snapshot()?.appointments).toHaveLength(2))
    const walkIn = persistence.snapshot()?.appointments.find((row) => row.patientId === 'p2')
    expect(walkIn).toMatchObject({ status: 'checked_in', reason: 'Nail trim', durationMin: 30 })
    expect(screen.getByTestId(`queue-row-${walkIn?.id}`)).toBeTruthy()
    expect(haptics.calls).toEqual(['confirm'])
    await screen.unmount()
  })

  it('reports a missing patient instead of queueing a walk-in', async () => {
    const handlers = mockHandlers()
    handlers.onWalkIn = jest.fn(() => PATIENT_MISSING)
    const screen = await render(
      <WalkInHarness handlers={handlers} />,
    )
    await fireEvent.press(screen.getByTestId('walk-in-open'))
    await fireEvent.changeText(screen.getByTestId('walk-in-search'), 'Milo')
    await fireEvent.press(screen.getByTestId('walk-in-patient-option-p1'))
    await fireEvent.press(screen.getByTestId('walk-in-add'))
    expect(screen.getByTestId('walk-in-error').props.children).toBe(PATIENT_MISSING)
  })
})

const WalkInHarness = ({ handlers }: { handlers: AppointmentActionHandlers }) => (
  <DayBoard data={seededState([])} today={TODAY} actionHandlers={handlers} />
)
