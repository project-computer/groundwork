import { formatClinicTime } from '@groundwork/clinic-core/lib/format'
import type { Appointment } from '@groundwork/clinic-core'
import { ListRow } from '../../components/list-row'
import { StatusPill } from '../../components/status-pill'
import { translate } from '../../lib/i18n'
import { appointmentStatusLabel } from './day'

export interface AppointmentRowProps {
  appointment: Appointment
  patientName?: string
  testID?: string
}

export const AppointmentRow = ({ appointment, patientName, testID }: AppointmentRowProps) => (
  <ListRow
    testID={testID}
    title={`${formatClinicTime(appointment.startsAt)} • ${patientName ?? translate('Patient')}`}
    subtitle={appointment.reason || undefined}
    trailing={<StatusPill status={appointment.status} label={appointmentStatusLabel(appointment.status)} />}
  />
)
