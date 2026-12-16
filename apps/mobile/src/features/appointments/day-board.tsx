import { useMemo, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { clinicTodayKey } from '@groundwork/clinic-core/lib/schedule'
import type { ClinicState } from '@groundwork/clinic-core'
import { useTheme } from '../../components/theme'
import { translate } from '../../lib/i18n'
import { ActionableAppointmentRow } from './appointment-actions'
import { AppointmentRow } from './appointment-row'
import { DayAppointmentList } from './day-list'
import { DayNav } from './day-nav'
import { waitingOnDay } from './day'
import { WalkInForm } from './walk-in-form'
import type { AppointmentActionHandlers } from './today-actions'

export interface DayBoardProps {
  data: ClinicState
  /** Pins clinic today in tests when set. */
  today?: string
  onOpenAppointment?: (id: string) => void
  /** When set, rows gain swipe + button actions and the queue gains walk-ins. */
  actionHandlers?: AppointmentActionHandlers
}

export const DayBoard = ({ data, today: todayProp, onOpenAppointment, actionHandlers }: DayBoardProps) => {
  const theme = useTheme()
  const today = todayProp ?? clinicTodayKey()
  const [selectedDay, setSelectedDay] = useState(today)
  const [walkInOpen, setWalkInOpen] = useState(false)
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
        ) : actionHandlers ? (
          waiting.map((appointment) => (
            <ActionableAppointmentRow
              key={appointment.id}
              testID={`queue-row-${appointment.id}`}
              appointment={appointment}
              patientName={patientName.get(appointment.patientId)}
              onPress={onOpenAppointment ? () => onOpenAppointment(appointment.id) : undefined}
              handlers={actionHandlers}
              actionTestIdPrefix="queue"
            />
          ))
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
        {actionHandlers ? (
          walkInOpen ? (
            <WalkInForm data={data} onSubmit={actionHandlers.onWalkIn} onCancel={() => setWalkInOpen(false)} />
          ) : (
            <Pressable
              testID="walk-in-open"
              accessibilityRole="button"
              onPress={() => setWalkInOpen(true)}
              style={[styles.walkInButton, { borderColor: theme.inputBorder }]}
            >
              <Text style={[styles.walkInLabel, { color: theme.foreground }]}>{translate('Add walk-in')}</Text>
            </Pressable>
          )
        ) : null}
      </View>
      <DayAppointmentList data={data} day={selectedDay} today={today} onOpenAppointment={onOpenAppointment} actionHandlers={actionHandlers} />
    </View>
  )
}

const styles = StyleSheet.create({
  root: { gap: 8 },
  header: { fontSize: 15, fontWeight: '700' },
  empty: { fontSize: 14 },
  walkInButton: { minHeight: 44, borderWidth: 1, borderRadius: 10, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center' },
  walkInLabel: { fontSize: 14, fontWeight: '600' },
})
