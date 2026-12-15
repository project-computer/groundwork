import { useLocalSearchParams } from 'expo-router'
import { ScrollView, Text } from 'react-native'
import { Trans } from '@lingui/react/macro'
import { formatClinicDate } from '@clinic-core/lib/format'
import { useMobileStore } from '../../src/store/mobile-store'
import { Card, Screen, SectionTitle } from '../../src/components/ui'
import { useTheme } from '../../src/theme'

export default function PatientDetailScreen() {
  const theme = useTheme()
  const { id } = useLocalSearchParams<{ id: string }>()
  const { data } = useMobileStore()
  const patient = data.patients.find((p) => p.id === id)
  const owner = patient ? data.owners.find((o) => o.id === patient.ownerId) : undefined
  const visits = patient ? data.visits.filter((v) => v.patientId === patient.id).sort((a, b) => b.openedAt.localeCompare(a.openedAt)) : []

  if (!patient) {
    return (
      <Screen>
        <Text style={{ color: theme.muted }}>
          <Trans>Patient not found.</Trans>
        </Text>
      </Screen>
    )
  }

  return (
    <ScrollView style={{ backgroundColor: theme.background }}>
      <Screen>
        <SectionTitle>{patient.name}</SectionTitle>
        <Card>
          <Text style={{ color: theme.muted }}>
            {patient.mrn} · {patient.species} · {patient.sex}
          </Text>
          {patient.breed ? <Text style={{ color: theme.text }}>{patient.breed}</Text> : null}
          {patient.microchip ? (
            <Text style={{ color: theme.text }}>
              <Trans>Microchip</Trans>: {patient.microchip}
            </Text>
          ) : null}
          <Text style={{ color: theme.text }}>
            <Trans>Owner</Trans>: {owner?.name ?? '—'} {owner?.phone ?? ''}
          </Text>
          {patient.allergies.length > 0 ? (
            <Text style={{ color: theme.text }}>
              <Trans>Allergies</Trans>: {patient.allergies.join(', ')}
            </Text>
          ) : null}
          {patient.medicalAlerts.length > 0 ? (
            <Text style={{ color: theme.text }}>
              <Trans>Medical alerts</Trans>: {patient.medicalAlerts.join(', ')}
            </Text>
          ) : null}
        </Card>
        <SectionTitle>
          <Trans>Visits</Trans>
        </SectionTitle>
        {visits.length === 0 ? (
          <Text style={{ color: theme.muted }}>
            <Trans>No visits yet.</Trans>
          </Text>
        ) : (
          visits.map((v) => (
            <Card key={v.id}>
              <Text style={{ color: theme.text, fontWeight: '600' }}>{formatClinicDate(v.openedAt)}</Text>
              <Text style={{ color: theme.muted }}>{v.cc || v.assessment.notes}</Text>
            </Card>
          ))
        )}
      </Screen>
    </ScrollView>
  )
}
