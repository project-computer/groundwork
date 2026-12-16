import { describe, expect, it } from 'vitest'
import {
  apptDay,
  clinicNowIso,
  clinicTodayKey,
  eventBox,
  isoAtMinutes,
  layoutDay,
  minutesIntoDay,
  minutesLabel,
  rangeLabel,
  snapMinutes,
  weekDays,
} from '@/shared/lib/schedule'
import type { Appointment } from '@/shared/domain/types'

const appt = (id: string, startsAt: string, durationMin: number): Appointment => ({
  id,
  patientId: 'p-1',
  startsAt: `2026-12-07T${startsAt}:00+07:00`,
  durationMin,
  reason: 'Check-up',
  vetName: '',
  status: 'booked',
  version: 1,
})

describe('weekDays', () => {
  it('returns the Monday-start week containing the day', () => {
    // 2026-10-28 is a Wednesday: the week runs Oct 26 (Mon) – Nov 1 (Sun).
    expect(weekDays('2026-10-28')).toEqual([
      '2026-10-26',
      '2026-10-27',
      '2026-10-28',
      '2026-10-29',
      '2026-10-30',
      '2026-10-31',
      '2026-11-01',
    ])
  })

  it('handles a Sunday by starting the week six days back', () => {
    expect(weekDays('2026-11-01')[0]).toBe('2026-10-26')
  })
})

describe('clinic day bucketing (BUG-13)', () => {
  it('buckets a UTC instant onto its clinic (+07:00) calendar day', () => {
    // 01:30 ICT on Dec 13 is still Dec 12 in UTC.
    expect(apptDay('2026-12-12T18:30:04.001Z')).toBe('2026-12-13')
    expect(apptDay('2026-12-13T10:00:00+07:00')).toBe('2026-12-13')
    expect(apptDay('2026-12-13')).toBe('2026-12-13')
  })

  it('buckets the exact clinic midnight boundary', () => {
    expect(apptDay('2026-12-12T16:59:00Z')).toBe('2026-12-12')
    expect(apptDay('2026-12-12T17:00:00Z')).toBe('2026-12-13')
    expect(apptDay('2026-12-12T17:30:00Z')).toBe('2026-12-13')
  })

  it('converts other offsets (incl. colon-less) onto the clinic day', () => {
    expect(apptDay('2026-12-12T20:00:00-05:00')).toBe('2026-12-13')
    expect(apptDay('2026-12-12T17:30:00+0700')).toBe('2026-12-12')
  })

  it('falls back to the written date for unparseable offset timestamps', () => {
    expect(apptDay('2026-12-13T99:99:99Z')).toBe('2026-12-13')
  })

  it('formats now in clinic time', () => {
    expect(clinicNowIso(new Date('2026-12-12T18:30:00.000Z'))).toBe('2026-12-13T01:30:00+07:00')
  })

  it('derives the clinic today across midnight in any device timezone', () => {
    expect(clinicTodayKey(new Date('2026-12-12T18:30:00.000Z'))).toBe('2026-12-13')
    expect(clinicTodayKey(new Date('2026-12-12T16:59:00.000Z'))).toBe('2026-12-12')
    expect(clinicTodayKey(new Date('2026-12-12T17:00:00.000Z'))).toBe('2026-12-13')
  })

  it('reads minutes into the clinic day from a UTC instant', () => {
    expect(minutesIntoDay('2026-12-12T18:30:00.000Z')).toBe(90)
  })
})

describe('minutesIntoDay / isoAtMinutes', () => {
  it('reads the clock time off the timestamp', () => {
    expect(minutesIntoDay('2026-12-07T08:30:00+07:00')).toBe(8 * 60 + 30)
    expect(minutesIntoDay('2026-12-07T00:00:00+07:00')).toBe(0)
  })

  it('round-trips a day key and minutes back to a clinic timestamp', () => {
    expect(isoAtMinutes('2026-12-07', 9 * 60 + 15)).toBe('2026-12-07T09:15:00+07:00')
  })

  it('clamps to the last representable minute of the day', () => {
    expect(isoAtMinutes('2026-12-07', 24 * 60)).toBe('2026-12-07T23:59:00+07:00')
  })
})

describe('snapMinutes', () => {
  it('snaps to the 15-minute drag grid across the whole day', () => {
    expect(snapMinutes(7)).toBe(0)
    expect(snapMinutes(8)).toBe(15)
    expect(snapMinutes(37)).toBe(30)
    expect(snapMinutes(10 * 60 + 53)).toBe(11 * 60)
  })

  it('clamps to the day', () => {
    expect(snapMinutes(-20)).toBe(0)
    expect(snapMinutes(24 * 60 + 40)).toBe(24 * 60)
  })
})

describe('minutesLabel / rangeLabel', () => {
  it('renders minutes-from-midnight as HH:MM', () => {
    expect(minutesLabel(0)).toBe('00:00')
    expect(minutesLabel(8 * 60 + 30)).toBe('08:30')
    expect(minutesLabel(18 * 60)).toBe('18:00')
  })

  it('collapses an empty range to its start', () => {
    expect(rangeLabel(9 * 60, 9 * 60)).toBe('09:00')
    expect(rangeLabel(9 * 60 + 15, 10 * 60)).toBe('09:15 – 10:00')
  })
})

describe('layoutDay', () => {
  it('leaves non-overlapping appointments in one full-width column', () => {
    const laid = layoutDay([appt('a', '09:00', 30), appt('b', '10:00', 30)])
    expect(laid.map((item) => [item.appointment.id, item.column, item.columns])).toEqual([
      ['a', 0, 1],
      ['b', 0, 1],
    ])
  })

  it('splits overlapping appointments into side-by-side lanes', () => {
    const laid = layoutDay([appt('a', '09:00', 60), appt('b', '09:30', 60), appt('c', '10:00', 60)])
    // c overlaps b but starts after a ends: group has three events, two lanes.
    expect(laid.find((item) => item.appointment.id === 'a')).toMatchObject({ column: 0, columns: 2 })
    expect(laid.find((item) => item.appointment.id === 'b')).toMatchObject({ column: 1, columns: 2 })
    expect(laid.find((item) => item.appointment.id === 'c')).toMatchObject({ column: 0, columns: 2 })
  })

  it('reuses a lane once its appointment has ended', () => {
    const laid = layoutDay([appt('a', '09:00', 30), appt('b', '09:15', 30), appt('c', '09:45', 30)])
    // a and b overlap (two lanes); c starts after both ended but stays in the
    // same transitive group only if it overlaps b's end... it does not.
    expect(laid.map((item) => [item.appointment.id, item.column, item.columns])).toEqual([
      ['a', 0, 2],
      ['b', 1, 2],
      ['c', 0, 1],
    ])
  })

  it('sorts by start and clamps the end to the day', () => {
    const laid = layoutDay([appt('late', '23:30', 90), appt('early', '08:00', 30)])
    expect(laid.map((item) => item.appointment.id)).toEqual(['early', 'late'])
    expect(laid[1].endMin).toBe(24 * 60)
  })
})

describe('eventBox', () => {
  it('positions and scales an appointment against the hour height', () => {
    expect(eventBox(9 * 60 + 30, 45, 56)).toEqual({ top: 532, height: 42 })
  })
})
