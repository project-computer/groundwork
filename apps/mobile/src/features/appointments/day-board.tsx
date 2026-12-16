import { useMemo, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { clinicTodayKey } from '@groundwork/clinic-core/lib/schedule'
import type { ClinicState } from '@groundwork/clinic-core'
import { useTheme } from '../../components/theme'
import { translate } from '../../lib/i18n'
import { AppointmentRow } from './appointment-row'
import { DayAppointmentList } from './day-list'
import { DayNav } from './day-nav'
import { waitingOnDay } from './day'

export interface DayBoardProps {
  data: ClinicState
  /** Pins clinic today in tests when set. */
  today?: string
  onOpenAppointment?: (id: string) => void
}

export const DayBoard = ({ data, today: todayProp, onOpenAppointment }: DayBoardProps) => {
  const theme = useTheme()
  const today = todayProp ?? clinicTodayKey()
  const [selectedDay, setSelectedDay] = useState(today)
  const waiting = useMemo(() => waitingOnDay(data, selectedDay), [data, selectedDay])
  const patientName = useMemo(() => new Map(data.patients.map((patient) => [patient.id, patient.name])), [data.patients])

  return (
    <View style={styles.root}>
      <DayNav day={selectedDay} today={today} onDayChange={setSelectedDay} />
      <View style={styles.root}>
        <Text accessibilityRole="header" style={[styles.header, { color: theme.foreground }]}>
          {translate('Waiting queue')}
        </Text>
        {waiting.length === 0 ? (
          <Text style={[styles.empty, { color: theme.mutedForeground }]}>{translate('No one waiting right now.')}</Text>
        ) : (
          waiting.map((appointment) => (
            <AppointmentRow
              key={appointment.id}
              testID={`queue-row-${appointment.id}`}
              appointment={appointment}
              patientName={patientName.get(appointment.patientId)}
              onPress={onOpenAppointment ? () => onOpenAppointment(appointment.id) : undefined}
            />
          ))
        )}
      </View>
      <DayAppointmentList data={data} day={selectedDay} today={today} onOpenAppointment={onOpenAppointment} />
    </View>
  )
}

const styles = StyleSheet.create({
  root: { gap: 8 },
  header: { fontSize: 15, fontWeight: '700' },
  empty: { fontSize: 14 },
})
