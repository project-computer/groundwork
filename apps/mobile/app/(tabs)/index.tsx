import { useEffect, useRef } from 'react'
import { Pressable, ScrollView, RefreshControl, Text, View } from 'react-native'
import { useRouter } from 'expo-router'
import { Trans, useLingui } from '@lingui/react/macro'
import { formatClinicTime, todayKey } from '@clinic-core/lib/format'
import { apptDay } from '@clinic-core/lib/schedule'
import type { Appointment } from '@clinic-core/domain/types'
import { useMobileStore } from '../../src/store/mobile-store'
import { scheduleAppointmentReminders } from '../../src/platform/notifications'
import { Card, Screen, SectionTitle, themeStyles } from '../../src/components/ui'
import { useTheme } from '../../src/theme'

const statusText = (status: string): string => status.replace(/_/g, ' ')

export default function TodayScreen() {
  const { t } = useLingui()
  const theme = useTheme()
  const styles = themeStyles(theme)
  const router = useRouter()
  const { data, session, dispatch, syncNow } = useMobileStore()
  const pendingStart = useRef(false)
  const today = todayKey()
  const ownerById = new Map(data.owners.map((o) => [o.id, o]))
  const todays = data.appointments
    .filter((a) => apptDay(a.startsAt) === today)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
  const waiting = todays.filter((a) => a.status === 'checked_in').length

  // startEncounter sets session.visitId in the reducer; follow it to the editor.
  useEffect(() => {
    if (pendingStart.current && session.visitId) {
      pendingStart.current = false
      router.push(`/visits/${session.visitId}`)
    }
  }, [session.visitId, router])

  // Keep 1-hour local reminders in step with the appointment list
  // (no-ops silently until notification permission is granted in Settings).
  useEffect(() => {
    void scheduleAppointmentReminders(
      data.appointments.map((a) => ({
        id: a.id,
        startsAt: a.startsAt,
        patientName: data.patients.find((p) => p.id === a.patientId)?.name ?? a.reason,
        reason: a.reason,
      })),
    )
  }, [data.appointments, data.patients])

  const start = (a: Appointment) => {
    pendingStart.current = true
    dispatch({ type: 'startEncounter', appointmentId: a.id })
  }

  const actionButton = (label: string, onPress: () => void, primary = false) => (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={[
        primary ? styles.primaryButton : undefined,
        !primary ? { borderWidth: 1, borderColor: theme.border, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 12, alignItems: 'center' as const } : undefined,
      ]}
    >
      <Text style={primary ? styles.primaryButtonText : { color: theme.text, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  )

  return (
    <ScrollView refreshControl={<RefreshControl refreshing={false} onRefresh={syncNow} />} style={{ backgroundColor: theme.background }}>
      <Screen>
        <SectionTitle>
          <Trans>Today</Trans>
        </SectionTitle>
        <Card>
          <Text style={{ color: theme.text }}>
            <Trans>Sync</Trans>: {session.syncStatus}
            {session.syncDirty ? ` · ${t`unsynced changes`}` : ''}
          </Text>
          <Text style={{ color: theme.muted }}>
            <Trans>Waiting</Trans>: {waiting}
          </Text>
        </Card>
        {todays.length === 0 ? (
          <Text style={{ color: theme.muted }}>
            <Trans>No appointments today.</Trans>
          </Text>
        ) : (
          todays.map((a) => {
            const patient = data.patients.find((p) => p.id === a.patientId)
            const visit = data.visits.find((v) => v.appointmentId === a.id)
            return (
              <Card key={a.id}>
                <Text style={{ color: theme.text, fontWeight: '600' }}>
                  {formatClinicTime(a.startsAt)} · {patient?.name ?? a.reason}
                </Text>
                <Text style={{ color: theme.muted }}>
                  {statusText(a.status)}
                  {a.vetName ? ` · ${a.vetName}` : ''}
                  {patient ? ` · ${ownerById.get(patient.ownerId)?.name ?? ''}` : ''}
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 }}>
                  {a.status === 'booked' ? actionButton(t`Check in`, () => dispatch({ type: 'setAppointmentStatus', id: a.id, status: 'checked_in' })) : null}
                  {a.status === 'checked_in' ? actionButton(t`Start visit`, () => start(a), true) : null}
                  {a.status === 'in_consult' && visit
                    ? actionButton(t`Open visit`, () => router.push(`/visits/${visit.id}`), true)
                    : null}
                  {a.status === 'in_consult' ? actionButton(t`Complete`, () => dispatch({ type: 'setAppointmentStatus', id: a.id, status: 'completed' })) : null}
                  {(a.status === 'booked' || a.status === 'checked_in') ? (
                    <>
                      {actionButton(t`Cancel`, () => dispatch({ type: 'setAppointmentStatus', id: a.id, status: 'cancelled' }))}
                      {actionButton(t`No-show`, () => dispatch({ type: 'setAppointmentStatus', id: a.id, status: 'no_show' }))}
                    </>
                  ) : null}
                </View>
              </Card>
            )
          })
        )}
        <View style={{ height: 24 }} />
      </Screen>
    </ScrollView>
  )
}
