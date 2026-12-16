import { compareTime } from '@groundwork/clinic-core/lib/format'
import { apptDay } from '@groundwork/clinic-core/lib/schedule'
import type { Appointment, ClinicState } from '@groundwork/clinic-core'
import { translate } from '../../lib/i18n'

/** Ordered by `compareTime`, never lexically: offset timestamps do not sort as strings. */
export const appointmentsOnDay = (data: ClinicState, day: string): Appointment[] =>
  data.appointments
    .filter((appointment) => apptDay(appointment.startsAt) === day)
    .toSorted((a, b) => compareTime(a.startsAt, b.startsAt))

/** Walk-ins carry no marker field; they are checked in with no slot, so this filter includes them. */
export const waitingOnDay = (data: ClinicState, day: string): Appointment[] =>
  appointmentsOnDay(data, day).filter((appointment) => appointment.status === 'checked_in')

const STATUS_SOURCES: Record<string, string> = {
  booked: 'booked',
  checked_in: 'checked in',
  in_consult: 'in consultation',
  completed: 'completed',
  cancelled: 'cancelled',
  no_show: 'no show',
}

/** Source strings match desktop `statusLabel`, so both PO catalogs already carry them. */
export const appointmentStatusLabel = (status: string): string => {
  const source = STATUS_SOURCES[status]
  return source ? translate(source) : status.replace(/_/g, ' ')
}
