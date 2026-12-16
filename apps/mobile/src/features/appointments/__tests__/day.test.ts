import { createEmptyClinicState, type Appointment, type ClinicState } from '@groundwork/clinic-core'
import { activateLocale } from '../../../lib/i18n'
import { appointmentStatusLabel, appointmentsOnDay, waitingOnDay } from '../day'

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

// 17:30Z is the 00:30 ICT walk-in instant, stamped UTC.
const fixture = (): ClinicState => ({
  ...createEmptyClinicState(() => 'clinic-1'),
  patients: [
    { id: 'p1', ownerId: 'o1', mrn: 'PT-2026-0001', name: 'Milo', species: 'Dog', breed: '', sex: 'Male', birthDate: '2024-01-01', allergies: [], medicalAlerts: [], version: 1 },
    { id: 'p2', ownerId: 'o1', mrn: 'PT-2026-0002', name: 'Luna', species: 'Cat', breed: '', sex: 'Female', birthDate: '2023-05-01', allergies: [], medicalAlerts: [], version: 1 },
  ],
  appointments: [
    appt({ id: 'a-walk-in', patientId: 'p2', startsAt: '2026-12-12T17:30:00.000Z', status: 'checked_in', reason: 'Walk-in' }),
    appt({ id: 'a-completed', startsAt: '2026-12-13T08:00:00+07:00', status: 'completed' }),
    appt({ id: 'a-booked', startsAt: '2026-12-13T09:00:00+07:00' }),
    appt({ id: 'a-checked-in', startsAt: '2026-12-13T10:00:00+07:00', status: 'checked_in' }),
    // 08:56Z sorts before 09:00+07:00 lexically, after it chronologically.
    appt({ id: 'a-utc', startsAt: '2026-12-13T08:56:00Z' }),
    appt({ id: 'a-prev-day', startsAt: '2026-12-12T23:30:00+07:00' }),
    appt({ id: 'a-next-day', startsAt: '2026-12-14T09:00:00+07:00' }),
  ],
})

describe('clinic-day bucketing (mobile boards)', () => {
  afterEach(() => {
    activateLocale('en')
  })

  it('places the 00:30 walk-in on the clinic day, not the UTC day', () => {
    const data = fixture()
    expect(appointmentsOnDay(data, '2026-12-13').map((a) => a.id)).toContain('a-walk-in')
    expect(appointmentsOnDay(data, '2026-12-12').map((a) => a.id)).not.toContain('a-walk-in')
    expect(appointmentsOnDay(data, '2026-12-12').map((a) => a.id)).toEqual(['a-prev-day'])
  })

  it('orders the day chronologically (compareTime), never lexically', () => {
    const data = fixture()
    expect(appointmentsOnDay(data, '2026-12-13').map((a) => a.id)).toEqual(['a-walk-in', 'a-completed', 'a-booked', 'a-checked-in', 'a-utc'])
  })

  it('waiting queue is the day checked-in appointments, walk-ins included', () => {
    const data = fixture()
    expect(waitingOnDay(data, '2026-12-13').map((a) => a.id)).toEqual(['a-walk-in', 'a-checked-in'])
    expect(waitingOnDay(data, '2026-12-12')).toEqual([])
  })

  it('localizes every appointment status (en source, th catalog)', () => {
    expect(appointmentStatusLabel('booked')).toBe('booked')
    expect(appointmentStatusLabel('checked_in')).toBe('checked in')
    expect(appointmentStatusLabel('in_consult')).toBe('in consultation')
    expect(appointmentStatusLabel('completed')).toBe('completed')
    expect(appointmentStatusLabel('cancelled')).toBe('cancelled')
    expect(appointmentStatusLabel('no_show')).toBe('no show')
    expect(appointmentStatusLabel('mystery_status')).toBe('mystery status')

    activateLocale('th')
    expect(appointmentStatusLabel('checked_in')).toBe('เช็คอินแล้ว')
    expect(appointmentStatusLabel('booked')).toBe('นัดไว้')
    expect(appointmentStatusLabel('no_show')).toBe('ไม่มาตามนัด')
  })
})
