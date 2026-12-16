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

const STATUS_LABEL: Record<string, () => string> = {
  booked: () => translate('booked'),
  checked_in: () => translate('checked in'),
  in_consult: () => translate('in consultation'),
  completed: () => translate('completed'),
  cancelled: () => translate('cancelled'),
  no_show: () => translate('no show'),
}

export const appointmentStatusLabel = (status: string): string =>
  STATUS_LABEL[status]?.() ?? status.replace(/_/g, ' ')
