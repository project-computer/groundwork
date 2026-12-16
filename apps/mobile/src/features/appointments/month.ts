import { monthGrid } from '@groundwork/clinic-core/lib/format'
import { apptDay, weekDays } from '@groundwork/clinic-core/lib/schedule'
import type { ClinicState } from '@groundwork/clinic-core'
import { currentLocale } from '../../lib/i18n'

export interface MonthDayCell {
  iso: string
  inMonth: boolean
  isToday: boolean
  count: number
}

const intlLocale = (): string => (currentLocale() === 'th' ? 'th-TH' : 'en-GB')

export const monthTitle = (iso: string): string =>
  new Intl.DateTimeFormat(intlLocale(), { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${iso.slice(0, 7)}-01T12:00:00Z`),
  )

export interface WeekdayHeader {
  iso: string
  label: string
}

export const weekdayHeaders = (anchor: string): WeekdayHeader[] =>
  weekDays(anchor).map((iso) => ({
    iso,
    label: new Intl.DateTimeFormat(intlLocale(), { weekday: 'narrow', timeZone: 'UTC' }).format(new Date(`${iso}T12:00:00Z`)),
  }))

export const appointmentCountsByDay = (data: ClinicState): Map<string, number> => {
  const counts = new Map<string, number>()
  for (const appointment of data.appointments) {
    const day = apptDay(appointment.startsAt)
    counts.set(day, (counts.get(day) ?? 0) + 1)
  }
  return counts
}

export const monthWeeks = (anchor: string, data: ClinicState, today: string): MonthDayCell[][] => {
  const counts = appointmentCountsByDay(data)
  const monthKey = anchor.slice(0, 7)
  const cells = monthGrid(anchor).map((iso) => ({
    iso,
    inMonth: iso.slice(0, 7) === monthKey,
    isToday: iso === today,
    count: counts.get(iso) ?? 0,
  }))
  return Array.from({ length: 6 }, (_, week) => cells.slice(week * 7, week * 7 + 7))
}
