import { fireEvent, render } from '@testing-library/react-native'
import { createEmptyClinicState, type Appointment, type ClinicState } from '@groundwork/clinic-core'
import { dayLabel } from '@groundwork/clinic-core/lib/schedule'
import { activateLocale } from '../../../lib/i18n'
import { DayAppointments } from '../day-appointments'
import { DayBoard } from '../day-board'

const TODAY = '2026-12-13'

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

const fixture = (): ClinicState => ({
  ...createEmptyClinicState(() => 'clinic-1'),
  patients: [
    { id: 'p1', ownerId: 'o1', mrn: 'PT-2026-0001', name: 'Milo', species: 'Dog', breed: '', sex: 'Male', birthDate: '2024-01-01', allergies: [], medicalAlerts: [], version: 1 },
    { id: 'p2', ownerId: 'o1', mrn: 'PT-2026-0002', name: 'Luna', species: 'Cat', breed: '', sex: 'Female', birthDate: '2023-05-01', allergies: [], medicalAlerts: [], version: 1 },
  ],
  appointments: [
    // Reducer walk-in shape: checked_in, clinic-offset 00:30 stamp.
    appt({ id: 'a-walk-in', patientId: 'p2', startsAt: '2026-12-13T00:30:00+07:00', status: 'checked_in', reason: 'Walk-in' }),
    appt({ id: 'a-booked', startsAt: '2026-12-13T09:00:00+07:00' }),
    appt({ id: 'a-prev-day', startsAt: '2026-12-12T10:00:00+07:00' }),
    appt({ id: 'a-next-day', patientId: 'p2', startsAt: '2026-12-14T11:00:00+07:00', reason: 'Dental' }),
  ],
})

describe('DayBoard (mobile Today tab, read-only)', () => {
  afterEach(() => {
    activateLocale('en')
  })

  it('shows the waiting queue above the day appointments, walk-in included, with localized pills', async () => {
    const screen = await render(<DayBoard data={fixture()} today={TODAY} />)

    expect(screen.getByText('Waiting queue')).toBeTruthy()
    expect(screen.getByTestId('queue-row-a-walk-in')).toBeTruthy()
    expect(screen.getByTestId('appointment-row-a-walk-in')).toBeTruthy()
    expect(screen.getByTestId('appointment-row-a-booked')).toBeTruthy()
    expect(screen.queryByTestId('appointment-row-a-next-day')).toBeNull()

    const tree = JSON.stringify(screen.toJSON())
    expect(tree.indexOf('Waiting queue')).toBeLessThan(tree.indexOf('Appointments'))
    expect(tree.indexOf('queue-row-a-walk-in')).toBeLessThan(tree.indexOf('appointment-row-a-booked'))

    expect(screen.getAllByText('checked in')).toHaveLength(2)
    expect(screen.getByText('booked')).toBeTruthy()
    expect(screen.getAllByText('00:30 • Luna')).toHaveLength(2)
  })

  it('previous / next / Today navigation changes the visible clinic day', async () => {
    const screen = await render(<DayBoard data={fixture()} today={TODAY} />)
    expect(screen.getByTestId('day-label').props.children).toBe(dayLabel(TODAY))

    await fireEvent.press(screen.getByTestId('day-next'))
    expect(screen.getByTestId('day-label').props.children).toBe(dayLabel('2026-12-14'))
    expect(screen.getByTestId('appointment-row-a-next-day')).toBeTruthy()
    expect(screen.queryByTestId('appointment-row-a-booked')).toBeNull()
    expect(screen.queryByTestId('queue-row-a-walk-in')).toBeNull()
    expect(screen.getByText('No one waiting right now.')).toBeTruthy()

    await fireEvent.press(screen.getByTestId('day-prev'))
    await fireEvent.press(screen.getByTestId('day-prev'))
    expect(screen.getByTestId('day-label').props.children).toBe(dayLabel('2026-12-12'))
    expect(screen.getByTestId('appointment-row-a-prev-day')).toBeTruthy()

    await fireEvent.press(screen.getByTestId('day-today'))
    expect(screen.getByTestId('day-label').props.children).toBe(dayLabel(TODAY))
    expect(screen.getByTestId('appointment-row-a-booked')).toBeTruthy()
  })

  it('shows the empty-day states on a day with nothing booked', async () => {
    const screen = await render(<DayBoard data={fixture()} today={TODAY} />)
    await fireEvent.press(screen.getByTestId('day-next'))
    await fireEvent.press(screen.getByTestId('day-next'))
    expect(screen.getByText('No appointments')).toBeTruthy()
    expect(screen.getByText('No one waiting right now.')).toBeTruthy()
  })

  it('localizes the queue header and status pills in Thai', async () => {
    activateLocale('th')
    const screen = await render(<DayBoard data={fixture()} today={TODAY} />)
    expect(screen.getByText('คิวรอ')).toBeTruthy()
    expect(screen.getAllByText('เช็คอินแล้ว')).toHaveLength(2)
    expect(screen.queryByText('checked in')).toBeNull()
  })
})

describe('DayAppointments (mobile Appointments tab, read-only)', () => {
  afterEach(() => {
    activateLocale('en')
  })

  it('lists only the selected day, with navigation and no queue section', async () => {
    const screen = await render(<DayAppointments data={fixture()} today={TODAY} />)

    expect(screen.getByTestId('appointment-row-a-booked')).toBeTruthy()
    expect(screen.queryByText('Waiting queue')).toBeNull()
    expect(screen.queryByTestId('queue-row-a-walk-in')).toBeNull()
    expect(screen.queryByTestId('appointment-row-a-prev-day')).toBeNull()

    await fireEvent.press(screen.getByTestId('day-next'))
    expect(screen.getByTestId('appointment-row-a-next-day')).toBeTruthy()
    expect(screen.queryByTestId('appointment-row-a-booked')).toBeNull()
  })

  it("uses the 'No appointments today' wording only on clinic today", async () => {
    const screen = await render(<DayAppointments data={{ ...fixture(), appointments: [] }} today={TODAY} />)
    expect(screen.getByText('No appointments today')).toBeTruthy()
    await fireEvent.press(screen.getByTestId('day-next'))
    expect(screen.getByText('No appointments')).toBeTruthy()
  })

  it('shows per-day counts and highlights today in the month grid', async () => {
    const screen = await render(<DayAppointments data={fixture()} today={TODAY} />)

    expect(screen.getByTestId('month-title').props.children).toBe('December 2026')
    expect(screen.getByTestId('month-count-2026-12-13').props.children).toBe(2)
    expect(screen.getByTestId('month-count-2026-12-14').props.children).toBe(1)
    expect(screen.queryByTestId('month-count-2026-12-15')).toBeNull()
    expect(screen.getByTestId('month-day-2026-11-30')).toBeTruthy()
    expect(JSON.stringify(screen.getByTestId('month-day-2026-12-13').props.style)).toContain('#55785a')
    expect(JSON.stringify(screen.getByTestId('month-day-2026-12-14').props.style)).not.toContain('#55785a')
  })

  it('tapping a month day selects it in the day list below', async () => {
    const screen = await render(<DayAppointments data={fixture()} today={TODAY} />)

    await fireEvent.press(screen.getByTestId('month-day-2026-12-14'))
    expect(screen.getByTestId('day-label').props.children).toBe(dayLabel('2026-12-14'))
    expect(screen.getByTestId('appointment-row-a-next-day')).toBeTruthy()
    expect(screen.queryByTestId('appointment-row-a-booked')).toBeNull()

    await fireEvent.press(screen.getByTestId('month-day-2026-12-12'))
    expect(screen.getByTestId('appointment-row-a-prev-day')).toBeTruthy()
  })

  it('month navigation changes the visible month without changing the selected day', async () => {
    const screen = await render(<DayAppointments data={fixture()} today={TODAY} />)

    await fireEvent.press(screen.getByTestId('month-next'))
    expect(screen.getByTestId('month-title').props.children).toBe('January 2027')
    expect(screen.getByTestId('appointment-row-a-booked')).toBeTruthy()

    await fireEvent.press(screen.getByTestId('month-prev'))
    await fireEvent.press(screen.getByTestId('month-prev'))
    expect(screen.getByTestId('month-title').props.children).toBe('November 2026')
    expect(screen.getByTestId('month-day-2026-11-30')).toBeTruthy()
  })

  it('opens booking with the selected date prefilled', async () => {
    const onBookAppointment = jest.fn()
    const screen = await render(<DayAppointments data={fixture()} today={TODAY} onBookAppointment={onBookAppointment} />)

    await fireEvent.press(screen.getByTestId('month-day-2026-12-14'))
    await fireEvent.press(screen.getByTestId('month-new-appointment'))
    expect(onBookAppointment).toHaveBeenCalledWith('2026-12-14')
  })

  it('localizes the month title in Thai', async () => {
    activateLocale('th')
    const screen = await render(<DayAppointments data={fixture()} today={TODAY} onBookAppointment={jest.fn()} />)
    expect(screen.getByTestId('month-title').props.children).toBe('ธันวาคม 2569')
    expect(screen.getByText('นัดหมายใหม่')).toBeTruthy()
  })
})
