import { FlatList, Text } from 'react-native'
import { Trans } from '@lingui/react/macro'
import { formatClinicDate, formatClinicTime } from '@clinic-core/lib/format'
import { useMobileStore } from '../../src/store/mobile-store'
import { Card, Screen, SectionTitle } from '../../src/components/ui'
import { useTheme } from '../../src/theme'

export default function AppointmentsScreen() {
  const theme = useTheme()
  const { data } = useMobileStore()
  const upcoming = [...data.appointments].sort((a, b) => a.startsAt.localeCompare(b.startsAt))

  return (
    <Screen>
      <SectionTitle>
        <Trans>Appointments</Trans>
      </SectionTitle>
      {upcoming.length === 0 ? (
        <Text style={{ color: theme.muted }}>
          <Trans>No appointments yet.</Trans>
        </Text>
      ) : (
        <FlatList
          contentContainerStyle={{ gap: 10 }}
          data={upcoming}
          keyExtractor={(a) => a.id}
          renderItem={({ item }) => {
            const patient = data.patients.find((p) => p.id === item.patientId)
            return (
              <Card>
                <Text style={{ color: theme.text, fontWeight: '600' }}>
                  {formatClinicDate(item.startsAt)} · {formatClinicTime(item.startsAt)} · {patient?.name ?? item.reason}
                </Text>
                <Text style={{ color: theme.muted }}>
                  {item.status.replace(/_/g, ' ')}
                  {item.vetName ? ` · ${item.vetName}` : ''} · {item.durationMin} min
                </Text>
              </Card>
            )
          }}
        />
      )}
    </Screen>
  )
}
