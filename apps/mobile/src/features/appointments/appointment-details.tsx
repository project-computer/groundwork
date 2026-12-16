import { useState, type ReactNode } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { formatClinicDate, formatClinicTime } from '@groundwork/clinic-core/lib/format'
import { EmptyState } from '../../components/empty-state'
import { useTheme } from '../../components/theme'
import { translate } from '../../lib/i18n'
import { useMobileStore } from '../../store/mobile-store'
import { BookingForm } from './booking-form'

export interface AppointmentDetailsProps {
  appointmentId: string
  onBack: () => void
}

/** Statuses the reducer allows rescheduling from (booked / checked-in). */
const RESCHEDULABLE = new Set(['booked', 'checked_in'])

/**
 * Appointment details (W4): who, when, why and with which veterinarian,
 * read from the live store. Rescheduling from here swaps in the booking
 * form in reschedule mode, so the Appointment keeps its identity and
 * history — only the time (and duration) change.
 */
export const AppointmentDetails = ({ appointmentId, onBack }: AppointmentDetailsProps) => {
  const theme = useTheme()
  const { store } = useMobileStore()
  const [rescheduling, setRescheduling] = useState(false)
  const appointment = store.data.appointments.find((row) => row.id === appointmentId)

  if (!appointment) {
    return (
      <View style={styles.root}>
        <EmptyState
          icon="calendar-outline"
          title={translate('Appointment not found')}
          message={translate('This appointment is not on this device yet. Sync and try again.')}
        />
      </View>
    )
  }

  if (rescheduling) {
    return (
      <BookingForm
        mode="reschedule"
        appointmentId={appointment.id}
        onDone={() => setRescheduling(false)}
        onCancel={() => setRescheduling(false)}
      />
    )
  }

  const patient = store.data.patients.find((row) => row.id === appointment.patientId)
  const owner = patient ? store.data.owners.find((row) => row.id === patient.ownerId) : undefined

  const detail = (label: string, value?: string): ReactNode =>
    value ? (
      <Text key={label} style={[styles.detail, { color: theme.foreground }]}>
        <Text style={{ color: theme.mutedForeground }}>{label}: </Text>
        {value}
      </Text>
    ) : null

  return (
    <View style={styles.root}>
      <Pressable testID="appointment-back" accessibilityRole="button" onPress={onBack} style={styles.back}>
        <Text style={[styles.backLabel, { color: theme.primary }]}>{translate('Back to appointments')}</Text>
      </Pressable>
      <Text style={[styles.title, { color: theme.foreground }]} accessibilityRole="header" testID="appointment-details-title">
        {patient?.name ?? translate('Patient')}
      </Text>
      {detail(translate('When'), `${formatClinicDate(appointment.startsAt)} • ${formatClinicTime(appointment.startsAt)} • ${appointment.durationMin} ${translate('min')}`)}
      {detail(translate('Reason'), appointment.reason)}
      {detail(translate('Veterinarian'), appointment.vetName || translate('Unassigned'))}
      {detail(translate('Owner'), owner ? [owner.name, owner.phone].filter(Boolean).join(' • ') : undefined)}
      {detail(translate('Status'), appointment.status.replace(/_/g, ' '))}
      {RESCHEDULABLE.has(appointment.status) ? (
        <Pressable
          testID="appointment-reschedule"
          accessibilityRole="button"
          onPress={() => setRescheduling(true)}
          style={[styles.button, { backgroundColor: theme.primary }]}
        >
          <Text style={[styles.buttonLabel, { color: theme.primaryForeground }]}>{translate('Reschedule')}</Text>
        </Pressable>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  root: { gap: 12 },
  back: { minHeight: 44, justifyContent: 'center' },
  backLabel: { fontSize: 15, fontWeight: '600' },
  title: { fontSize: 22, fontWeight: '700' },
  detail: { fontSize: 15 },
  button: { minHeight: 52, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  buttonLabel: { fontSize: 16, fontWeight: '600' },
})
