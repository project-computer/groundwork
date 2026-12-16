import { useState, type ReactNode } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import type { Patient, Visit } from '@groundwork/clinic-core'
import { formatClinicDate } from '@groundwork/clinic-core/lib/format'
import { EmptyState } from '../../components/empty-state'
import { Field } from '../../components/field'
import { useTheme } from '../../components/theme'
import { translate } from '../../lib/i18n'

export type VisitPatch = Partial<Omit<Visit, 'id' | 'patientId' | 'openedAt' | 'version'>>

export interface VisitViewProps {
  visit?: Visit
  patient?: Patient
  /** Returns to the Patient profile (stack pop from the route). */
  onBack?: () => void
  /** Section patches (route dispatches `visitPatch`); omitted renders read-only. */
  onPatch?: (patch: VisitPatch) => void
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/

const isCalendarDate = (value: string): boolean => {
  if (!DATE_PATTERN.test(value)) return false
  const [year, month, day] = value.split('-').map(Number) as [number, number, number]
  const parsed = new Date(Date.UTC(year, month - 1, day))
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day
}

interface VisitSectionProps {
  id: string
  code: string
  title: string
  done: boolean
  children: ReactNode
}

const VisitSection = ({ id, code, title, done, children }: VisitSectionProps) => {
  const theme = useTheme()
  return (
    <View style={styles.section}>
      <View style={styles.sectionHead}>
        <Text style={[styles.badge, { color: theme.primary, borderColor: theme.primary }]} accessibilityElementsHidden>
          {code}
        </Text>
        <Text style={[styles.sectionTitle, { color: theme.foreground }]} accessibilityRole="header">
          {title}
        </Text>
        {done ? (
          <Text testID={`visit-section-started-${id}`} accessibilityLabel={translate('Section started')} style={[styles.started, { color: theme.primary }]}>
            ✓
          </Text>
        ) : null}
      </View>
      {children}
    </View>
  )
}

/**
 * The Visit page (CONTEXT.md: one page, seven labelled sections, never
 * locked): CC, Hx and Plan are editable when `onPatch` is wired — each
 * keystroke patches through the reducer's `visitPatch` (the no-audit
 * section-edit exception) and the store autosaves. PE, Assessment, TX
 * and RX stay read-only until their editors land; without `onPatch` the
 * whole page renders as reading text.
 */
export const VisitView = ({ visit, patient, onBack, onPatch }: VisitViewProps) => {
  const theme = useTheme()
  const [followUpDraft, setFollowUpDraft] = useState(() => visit?.plan.followUpDate ?? '')
  const [followUpVisitId, setFollowUpVisitId] = useState(() => visit?.id ?? '')
  // The draft adopts a different Visit on arrival (the editor can mount
  // before hydration); within one Visit it owns partial typing while the
  // stored date only moves to complete, valid values.
  if ((visit?.id ?? '') !== followUpVisitId) {
    setFollowUpVisitId(visit?.id ?? '')
    setFollowUpDraft(visit?.plan.followUpDate ?? '')
  }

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

  const editFollowUpDate = (value: string): void => {
    setFollowUpDraft(value)
    if (!onPatch) return
    if (value === '') onPatch({ plan: { ...visit.plan, followUpDate: undefined } })
    else if (isCalendarDate(value)) onPatch({ plan: { ...visit.plan, followUpDate: value } })
  }
  const followUpInvalid = followUpDraft !== '' && !isCalendarDate(followUpDraft)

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

  const readOnly = (value: string): ReactNode => <Text style={[styles.sectionBody, { color: theme.foreground }]}>{value || '—'}</Text>

  return (
    <View style={styles.root} testID="visit-view">
      {back}
      {patient ? (
        <View style={styles.identity}>
          <Text style={[styles.patientName, { color: theme.foreground }]} accessibilityRole="header" testID="visit-patient-name">
            {patient.name}
          </Text>
          <Text style={[styles.detail, { color: theme.mutedForeground }]}>
            {patient.mrn} • {patient.species}
            {patient.breed ? ` • ${patient.breed}` : ''}
          </Text>
        </View>
      ) : null}
      <Text style={[styles.date, { color: theme.foreground }]} accessibilityRole="header">
        {formatClinicDate(visit.openedAt)}
      </Text>

      <VisitSection id="cc" code="CC" title={translate('CC — Chief complaint')} done={visit.cc.trim() !== ''}>
        {onPatch ? (
          <Field
            value={visit.cc}
            onChangeText={(cc) => onPatch({ cc })}
            placeholder={translate('Main reason for this visit')}
            accessibilityLabel={translate('CC — Chief complaint')}
            testID="encounter-cc"
            multiline
          />
        ) : (
          readOnly(visit.cc)
        )}
      </VisitSection>

      <VisitSection id="hx" code="Hx" title={translate('Hx — History')} done={visit.hx.trim() !== ''}>
        {onPatch ? (
          <Field
            value={visit.hx}
            onChangeText={(hx) => onPatch({ hx })}
            placeholder={translate('Present illness, onset, relevant background')}
            accessibilityLabel={translate('Hx — History')}
            testID="encounter-hx"
            multiline
          />
        ) : (
          readOnly(visit.hx)
        )}
      </VisitSection>

      <VisitSection id="pe" code="PE" title={translate('PE — Physical examination')} done={[visit.pe.weightKg, visit.pe.tempC, visit.pe.heartRate, visit.pe.respRate, visit.pe.notes].some((value) => value.trim() !== '')}>
        {readOnly(peValue)}
      </VisitSection>

      <VisitSection id="assessment" code="A" title={translate('Assessment')} done={visit.assessment.diagnoses.length > 0 || visit.assessment.notes.trim() !== ''}>
        {readOnly(assessmentValue)}
      </VisitSection>

      <VisitSection id="tx" code="TX" title={translate('TX — Treatment')} done={visit.tx.items.length > 0}>
        {readOnly(visit.tx.items.map((item) => item.description).join('; '))}
      </VisitSection>

      <VisitSection id="rx" code="RX" title={translate('RX — Prescription')} done={visit.rx.items.length > 0}>
        {readOnly(rxValue)}
      </VisitSection>

      <VisitSection id="plan" code="Plan" title={translate('Plan')} done={visit.plan.text.trim() !== '' || Boolean(visit.plan.followUpDate)}>
        {onPatch ? (
          <View style={styles.root}>
            <Field
              value={visit.plan.text}
              onChangeText={(text) => onPatch({ plan: { ...visit.plan, text } })}
              placeholder={translate('Next steps, owner instructions')}
              accessibilityLabel={translate('Plan')}
              testID="encounter-plan"
              multiline
            />
            <Field
              label={translate('Follow-up date (YYYY-MM-DD, optional)')}
              value={followUpDraft}
              onChangeText={editFollowUpDate}
              placeholder="YYYY-MM-DD"
              testID="encounter-follow-up-date"
            />
            {followUpInvalid ? (
              <Text style={[styles.error, { color: theme.destructive }]} accessibilityRole="alert" testID="encounter-follow-up-error">
                {translate('Give the follow-up date as YYYY-MM-DD.')}
              </Text>
            ) : null}
          </View>
        ) : (
          readOnly(planValue)
        )}
      </VisitSection>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { gap: 8 },
  back: { minHeight: 44, justifyContent: 'center' },
  backLabel: { fontSize: 15, fontWeight: '600' },
  identity: { gap: 2 },
  patientName: { fontSize: 22, fontWeight: '700' },
  detail: { fontSize: 14 },
  date: { fontSize: 20, fontWeight: '700' },
  section: { gap: 6, marginTop: 8 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  badge: { fontSize: 12, fontWeight: '700', borderWidth: 1, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2, overflow: 'hidden' },
  sectionTitle: { fontSize: 16, fontWeight: '600', flexShrink: 1 },
  started: { fontSize: 14, fontWeight: '700' },
  sectionBody: { fontSize: 15 },
  error: { fontSize: 14, fontWeight: '600' },
})
