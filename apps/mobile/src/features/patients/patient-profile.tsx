import type { ReactNode } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import type { ClinicState, Patient } from '@groundwork/clinic-core'
import { formatClinicDate } from '@groundwork/clinic-core/lib/format'
import { EmptyState } from '../../components/empty-state'
import { ListRow } from '../../components/list-row'
import { useTheme } from '../../components/theme'
import { translate } from '../../lib/i18n'

export interface PatientProfileProps {
  data: ClinicState
  patientId: string
}

/** Read-only patient profile (Phase 2): demographics + visit history.
 * Encounter capture lands in Phase 3 — no edit actions here. */
export const PatientProfile = ({ data, patientId }: PatientProfileProps) => {
  const theme = useTheme()
  const patient: Patient | undefined = data.patients.find((row) => row.id === patientId)
  if (!patient) {
    return (
      <View style={styles.root}>
        <EmptyState icon="person-outline" title={translate('Patient not found')} message={translate('This patient is not on this device yet. Sync and try again.')} />
      </View>
    )
  }
  const owner = data.owners.find((row) => row.id === patient.ownerId)
  const visits = data.visits.filter((visit) => visit.patientId === patient.id).toSorted((a, b) => b.openedAt.localeCompare(a.openedAt))

  const detail = (label: string, value?: string): ReactNode =>
    value ? (
      <Text key={label} style={[styles.detail, { color: theme.foreground }]}>
        <Text style={{ color: theme.mutedForeground }}>{label}: </Text>
        {value}
      </Text>
    ) : null

  return (
    <View style={styles.root}>
      <Text style={[styles.name, { color: theme.foreground }]} accessibilityRole="header">
        {patient.name}
      </Text>
      {detail(translate('MRN'), patient.mrn)}
      {detail(translate('Species'), patient.species)}
      {detail(translate('Sex'), patient.sex)}
      {detail(translate('Microchip'), patient.microchip)}
      {detail(translate('Owner'), owner ? `${owner.name} • ${owner.phone}` : undefined)}
      {detail(translate('Allergies'), patient.allergies.length > 0 ? patient.allergies.join(', ') : undefined)}
      {detail(translate('Medical alerts'), patient.medicalAlerts.length > 0 ? patient.medicalAlerts.join(', ') : undefined)}

      <Text style={[styles.section, { color: theme.foreground }]} accessibilityRole="header">
        {translate('Visit history')}
      </Text>
      {visits.length === 0 ? (
        <EmptyState icon="medkit-outline" title={translate('No visits yet')} />
      ) : (
        visits.map((visit) => (
          <ListRow
            key={visit.id}
            title={formatClinicDate(visit.openedAt)}
            subtitle={visit.cc || visit.plan.text || translate('Visit')}
          />
        ))
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  root: { gap: 8 },
  name: { fontSize: 22, fontWeight: '700' },
  detail: { fontSize: 15 },
  section: { fontSize: 17, fontWeight: '600', marginTop: 12 },
})
