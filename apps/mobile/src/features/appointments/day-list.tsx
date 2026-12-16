import { useMemo } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import type { ClinicState } from '@groundwork/clinic-core'
import { useTheme } from '../../components/theme'
import { translate } from '../../lib/i18n'
import { ActionableAppointmentRow } from './appointment-actions'
import { AppointmentRow } from './appointment-row'
import { appointmentsOnDay } from './day'
import type { AppointmentActionHandlers } from './today-actions'

export interface DayAppointmentListProps {
  data: ClinicState
  day: string
  today: string
  onOpenAppointment?: (id: string) => void
  actionHandlers?: AppointmentActionHandlers
}
export const DayAppointmentList = ({ data, day, today, onOpenAppointment, actionHandlers }: DayAppointmentListProps) => {
  const theme = useTheme()
  const appointments = useMemo(() => appointmentsOnDay(data, day), [data, day])
  const patientName = useMemo(() => new Map(data.patients.map((patient) => [patient.id, patient.name])), [data.patients])

  return (
    <View style={styles.root}>
      <Text accessibilityRole="header" style={[styles.header, { color: theme.foreground }]}>
        {translate('Appointments')}
      </Text>
      {appointments.length === 0 ? (
        <Text style={[styles.empty, { color: theme.mutedForeground }]}>
          {day === today ? translate('No appointments today') : translate('No appointments')}
        </Text>
      ) : (
        appointments.map((appointment) =>
          actionHandlers ? (
            <ActionableAppointmentRow
              key={appointment.id}
              testID={`appointment-row-${appointment.id}`}
              appointment={appointment}
              patientName={patientName.get(appointment.patientId)}
              onPress={onOpenAppointment ? () => onOpenAppointment(appointment.id) : undefined}
              handlers={actionHandlers}
              actionTestIdPrefix="appointment"
            />
          ) : (
            <AppointmentRow
              key={appointment.id}
              testID={`appointment-row-${appointment.id}`}
              appointment={appointment}
              patientName={patientName.get(appointment.patientId)}
              onPress={onOpenAppointment ? () => onOpenAppointment(appointment.id) : undefined}
            />
          ),
        )
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  root: { gap: 8 },
  header: { fontSize: 15, fontWeight: '700' },
  empty: { fontSize: 14 },
})
