import { createEmptyClinicState, type Appointment, type ClinicState } from '@groundwork/clinic-core'
import { activateLocale } from '../../../lib/i18n'
import { appointmentCountsByDay, monthTitle, monthWeeks, weekdayHeaders } from '../month'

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
  appointments: [
    appt({ id: 'a-walk-in', startsAt: '2026-12-12T17:30:00.000Z', status: 'checked_in', reason: 'Walk-in' }),
    appt({ id: 'a-booked' }),
    appt({ id: 'a-outside-before', startsAt: '2026-11-30T10:00:00+07:00' }),
    appt({ id: 'a-outside-after', startsAt: '2027-01-10T10:00:00+07:00' }),
    appt({ id: 'a-other-month', startsAt: '2026-11-15T10:00:00+07:00' }),
  ],
})

describe('month grid helper', () => {
  afterEach(() => {
    activateLocale('en')
  })

  it('builds six Monday-start weeks covering the anchor month', () => {
    const weeks = monthWeeks('2026-12-13', fixture(), '2026-12-13')
    expect(weeks).toHaveLength(6)
    expect(weeks.every((week) => week.length === 7)).toBe(true)
    expect(weeks[0]?.[0]?.iso).toBe('2026-11-30')
    expect(new Date('2026-11-30T12:00:00Z').getUTCDay()).toBe(1)
    expect(weeks[5]?.[6]?.iso).toBe('2027-01-10')
  })

  it('offsets the first week when the month starts on Sunday or Monday', () => {
    expect(monthWeeks('2026-02-15', fixture(), '2026-02-15')[0]?.[0]?.iso).toBe('2026-01-26')
    expect(monthWeeks('2026-06-15', fixture(), '2026-06-15')[0]?.[0]?.iso).toBe('2026-06-01')
  })

  it('marks outside-month days, today, and per-day counts on the clinic day', () => {
    const weeks = monthWeeks('2026-12-13', fixture(), '2026-12-13')
    const cells = weeks.flat()
    expect(cells.filter((cell) => cell.isToday).map((cell) => cell.iso)).toEqual(['2026-12-13'])
    expect(cells.find((cell) => cell.iso === '2026-11-30')).toMatchObject({ inMonth: false, count: 1 })
    expect(cells.find((cell) => cell.iso === '2026-12-01')).toMatchObject({ inMonth: true, count: 0 })
    expect(cells.find((cell) => cell.iso === '2026-12-13')).toMatchObject({ inMonth: true, count: 2 })
    expect(cells.find((cell) => cell.iso === '2027-01-10')).toMatchObject({ inMonth: false, count: 1 })
  })

  it('counts appointments by clinic day across the whole document', () => {
    const counts = appointmentCountsByDay(fixture())
    expect(counts.get('2026-12-13')).toBe(2)
    expect(counts.get('2026-11-30')).toBe(1)
    expect(counts.get('2026-11-15')).toBe(1)
    expect(counts.get('2026-12-14')).toBeUndefined()
  })

  it('localizes the month title and Monday-first weekday headers in English and Thai', () => {
    expect(monthTitle('2026-12-13')).toBe('December 2026')
    expect(weekdayHeaders('2026-12-13').map((header) => header.label)).toEqual(['M', 'T', 'W', 'T', 'F', 'S', 'S'])
    expect(weekdayHeaders('2026-12-13')[0]?.iso).toBe('2026-12-07')

    activateLocale('th')
    expect(monthTitle('2026-12-13')).toBe('ธันวาคม 2569')
    expect(weekdayHeaders('2026-12-13').map((header) => header.label)).toEqual(['จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส', 'อา'])
  })
})
