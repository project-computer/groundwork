import { Pressable, StyleSheet, Text, View } from 'react-native'
import type { Visit } from '@groundwork/clinic-core'
import { formatClinicDate } from '@groundwork/clinic-core/lib/format'
import { EmptyState } from '../../components/empty-state'
import { useTheme } from '../../components/theme'
import { translate } from '../../lib/i18n'

export interface VisitViewProps {
  visit?: Visit
  /** Returns to the Patient profile (stack pop from the route). */
  onBack?: () => void
}

interface VisitSectionProps {
  title: string
  value: string
}

/** One labelled Visit section (CONTEXT.md: CC, Hx, PE, Assessment, TX, RX, Plan). */
const VisitSection = ({ title, value }: VisitSectionProps) => {
  const theme = useTheme()
  return (
    <View style={styles.section}>
      <Text style={[styles.sectionTitle, { color: theme.foreground }]} accessibilityRole="header">
        {title}
      </Text>
      <Text style={[styles.sectionBody, { color: theme.foreground }]}>{value || '—'}</Text>
    </View>
  )
}

/** Read-only Visit (the atomic unit of the Medical Record): all seven
 * sections rendered as reading text, mirroring the desktop review summary.
 * Encounter capture/editing lands in a later write issue — no inputs here. */
export const VisitView = ({ visit, onBack }: VisitViewProps) => {
  const theme = useTheme()
  const back = onBack ? (
    <Pressable testID="visit-back" accessibilityRole="button" onPress={onBack} style={styles.back}>
      <Text style={[styles.backLabel, { color: theme.primary }]}>{translate('Back to patient profile')}</Text>
    </Pressable>
  ) : null

  if (!visit) {
    return (
      <View style={styles.root} testID="visit-view">
        {back}
        <EmptyState icon="medkit-outline" title={translate('Visit not found')} message={translate('This visit is not on this device yet. Sync and try again.')} />
      </View>
    )
  }

  const peValue = [
    visit.pe.weightKg && `${translate('weight')} ${visit.pe.weightKg} kg`,
    visit.pe.tempC && `${visit.pe.tempC} °C`,
    visit.pe.heartRate && `HR ${visit.pe.heartRate}`,
    visit.pe.respRate && `RR ${visit.pe.respRate}`,
    visit.pe.notes,
  ]
    .filter(Boolean)
    .join(' · ')

  const assessmentValue = [visit.assessment.diagnoses.map((diagnosis) => diagnosis.description).join(', '), visit.assessment.notes].filter(Boolean).join(' — ')
  const rxValue = visit.rx.items.map((row) => [row.medication, row.dose, row.route, row.frequency, row.duration, row.quantity && `${row.quantity}`].filter(Boolean).join(' ')).join('; ')
  const planValue = [visit.plan.text, visit.plan.followUpDate ? `${translate('Follow-up')}: ${formatClinicDate(visit.plan.followUpDate)}` : ''].filter(Boolean).join(' — ')

  return (
    <View style={styles.root} testID="visit-view">
      {back}
      <Text style={[styles.date, { color: theme.foreground }]} accessibilityRole="header">
        {formatClinicDate(visit.openedAt)}
      </Text>
      <VisitSection title={translate('CC — Chief complaint')} value={visit.cc} />
      <VisitSection title={translate('Hx — History')} value={visit.hx} />
      <VisitSection title={translate('PE — Physical examination')} value={peValue} />
      <VisitSection title={translate('Assessment')} value={assessmentValue} />
      <VisitSection title={translate('TX — Treatment')} value={visit.tx.items.map((item) => item.description).join('; ')} />
      <VisitSection title={translate('RX — Prescription')} value={rxValue} />
      <VisitSection title={translate('Plan')} value={planValue} />
    </View>
  )
}

const styles = StyleSheet.create({
  root: { gap: 8 },
  back: { minHeight: 44, justifyContent: 'center' },
  backLabel: { fontSize: 15, fontWeight: '600' },
  date: { fontSize: 20, fontWeight: '700' },
  section: { gap: 4, marginTop: 8 },
  sectionTitle: { fontSize: 16, fontWeight: '600' },
  sectionBody: { fontSize: 15 },
})
