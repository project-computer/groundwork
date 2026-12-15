import { ScrollView, RefreshControl, Text, View } from 'react-native'
import { Trans, useLingui } from '@lingui/react/macro'
import { formatClinicTime, todayKey } from '@clinic-core/lib/format'
import { apptDay } from '@clinic-core/lib/schedule'
import { useMobileStore } from '../../src/store/mobile-store'
import { Card, Screen, SectionTitle } from '../../src/components/ui'
import { useTheme } from '../../src/theme'

const statusText = (status: string): string => status.replace(/_/g, ' ')

export default function TodayScreen() {
  const { t } = useLingui()
  const theme = useTheme()
  const { data, session, syncNow } = useMobileStore()
  const today = todayKey()
  const ownerById = new Map(data.owners.map((o) => [o.id, o]))
  const todays = data.appointments
    .filter((a) => apptDay(a.startsAt) === today)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
  const waiting = todays.filter((a) => a.status === 'checked_in').length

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
              </Card>
            )
          })
        )}
        <View style={{ height: 24 }} />
      </Screen>
    </ScrollView>
  )
}
