import { useState, type ReactNode } from 'react'
import { Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native'
import type { Diagnosis, Patient, Visit } from '@groundwork/clinic-core'
import { formatClinicDate } from '@groundwork/clinic-core/lib/format'
import { EmptyState } from '../../components/empty-state'
import { Field } from '../../components/field'
import { SegmentedControl } from '../../components/segmented-control'
import { Sheet } from '../../components/sheet'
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
  /** Mints ids for added Diagnosis/Treatment/RX rows (route passes the store's). */
  newId?: () => string
  /** Discards the Visit (route dispatches `visitDiscard`); the confirmation sheet only shows when wired. */
  onDiscard?: () => void
  /** Attachments on this Visit, shown in the review summary like the web dialog. */
  attachmentCount?: number
}

const defaultNewId = (): string => crypto.randomUUID()

type VitalKey = 'weightKg' | 'tempC' | 'heartRate' | 'respRate'
type RxKey = keyof Visit['rx']['items'][number]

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
 * locked): every section is editable when `onPatch` is wired — each
 * keystroke patches through the reducer's `visitPatch` (the no-audit
 * section-edit exception) and the store autosaves. Without `onPatch` the
 * whole page renders as reading text.
 */
export const VisitView = ({ visit, patient, onBack, onPatch, onDiscard, attachmentCount, newId = defaultNewId }: VisitViewProps) => {
  const theme = useTheme()
  const [reviewing, setReviewing] = useState(false)
  const [discarding, setDiscarding] = useState(false)
  const [diagnosisDraft, setDiagnosisDraft] = useState('')
  const [txDraft, setTxDraft] = useState('')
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

  const removeButton = (testID: string, label: string, onPress: () => void): ReactNode => (
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={styles.removeButton}>
      <Text style={[styles.removeLabel, { color: theme.destructive }]}>×</Text>
    </Pressable>
  )
  const addButton = (testID: string, label: string, onPress: () => void): ReactNode => (
    <Pressable testID={testID} accessibilityRole="button" onPress={onPress} style={[styles.addButton, { borderColor: theme.border }]}>
      <Text style={[styles.addLabel, { color: theme.primary }]}>{label}</Text>
    </Pressable>
  )
  const addDiagnosis = (): void => {
    if (!onPatch || !diagnosisDraft.trim()) return
    onPatch({ assessment: { ...visit.assessment, diagnoses: [...visit.assessment.diagnoses, { id: newId(), description: diagnosisDraft.trim(), status: 'provisional' }] } })
    setDiagnosisDraft('')
  }
  const addTx = (): void => {
    if (!onPatch || !txDraft.trim()) return
    onPatch({ tx: { items: [...visit.tx.items, { id: newId(), description: txDraft.trim() }] } })
    setTxDraft('')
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

  // The web review dialog's rows (review-dialog.tsx), same labels and joins.
  const summaryRows = [
    { label: translate('CC — Chief complaint'), value: visit.cc },
    { label: translate('Hx — History'), value: visit.hx },
    { label: translate('PE — Physical examination'), value: peValue },
    { label: translate('Assessment'), value: assessmentValue },
    { label: translate('TX — Treatment'), value: visit.tx.items.map((item) => item.description).join('; ') },
    { label: translate('RX — Prescription'), value: rxValue },
    { label: translate('Plan'), value: planValue },
    ...(attachmentCount === undefined ? [] : [{ label: translate('Photos & documents'), value: `${attachmentCount}` }]),
  ]
  const shareSummary = (): void => {
    const identity = [patient?.name, patient?.mrn, patient?.species].filter(Boolean).join(' · ')
    const lines = [identity, formatClinicDate(visit.openedAt), '', ...summaryRows.map((row) => `${row.label}: ${row.value || '—'}`)]
    void Share.share({ message: lines.join('\n') })
  }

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
        {onPatch ? (
          <View style={styles.root}>
            {(
              [
                { key: 'weightKg', label: translate('Weight (kg)'), testID: 'encounter-pe-weight' },
                { key: 'tempC', label: translate('Temp (°C)'), testID: 'encounter-pe-temp' },
                { key: 'heartRate', label: translate('Heart rate'), testID: 'encounter-pe-heart-rate' },
                { key: 'respRate', label: translate('Resp rate'), testID: 'encounter-pe-resp-rate' },
              ] as { key: VitalKey; label: string; testID: string }[]
            ).map(({ key, label, testID }) => (
              <Field key={key} label={label} value={visit.pe[key]} onChangeText={(value) => onPatch({ pe: { ...visit.pe, [key]: value } })} keyboardType="decimal-pad" accessibilityLabel={label} testID={testID} />
            ))}
            <Field label={translate('Findings')} value={visit.pe.notes} onChangeText={(notes) => onPatch({ pe: { ...visit.pe, notes } })} accessibilityLabel={translate('Findings')} testID="encounter-pe-notes" multiline />
          </View>
        ) : (
          readOnly(peValue)
        )}
      </VisitSection>

      <VisitSection id="assessment" code="A" title={translate('Assessment')} done={visit.assessment.diagnoses.length > 0 || visit.assessment.notes.trim() !== ''}>
        {onPatch ? (
          <View style={styles.root}>
            {visit.assessment.diagnoses.map((diagnosis) => (
              <View key={diagnosis.id} style={styles.root}>
                <View style={styles.itemRow}>
                  <Text style={[styles.itemText, { color: theme.foreground }]}>{diagnosis.description}</Text>
                  {removeButton(`encounter-diagnosis-remove-${diagnosis.id}`, translate('Remove diagnosis'), () =>
                    onPatch({ assessment: { ...visit.assessment, diagnoses: visit.assessment.diagnoses.filter((row) => row.id !== diagnosis.id) } }),
                  )}
                </View>
                <SegmentedControl<Diagnosis['status']>
                  testID={`encounter-diagnosis-status-${diagnosis.id}`}
                  options={[
                    { label: translate('provisional'), value: 'provisional' },
                    { label: translate('confirmed'), value: 'confirmed' },
                  ]}
                  value={diagnosis.status}
                  onChange={(status) =>
                    onPatch({ assessment: { ...visit.assessment, diagnoses: visit.assessment.diagnoses.map((row) => (row.id === diagnosis.id ? { ...row, status } : row)) } })
                  }
                />
              </View>
            ))}
            <Field value={diagnosisDraft} onChangeText={setDiagnosisDraft} placeholder={translate('e.g. Parasitic otitis externa')} accessibilityLabel={translate('New diagnosis')} testID="encounter-diagnosis-input" />
            {addButton('encounter-add-diagnosis', translate('Add diagnosis'), addDiagnosis)}
            <Field label={translate('Clinical notes')} value={visit.assessment.notes} onChangeText={(notes) => onPatch({ assessment: { ...visit.assessment, notes } })} accessibilityLabel={translate('Clinical notes')} testID="encounter-assessment-notes" multiline />
          </View>
        ) : (
          readOnly(assessmentValue)
        )}
      </VisitSection>

      <VisitSection id="tx" code="TX" title={translate('TX — Treatment')} done={visit.tx.items.length > 0}>
        {onPatch ? (
          <View style={styles.root}>
            {visit.tx.items.map((item) => (
              <View key={item.id} style={styles.itemRow}>
                <Text style={[styles.itemText, { color: theme.foreground }]}>{item.description}</Text>
                {removeButton(`encounter-tx-remove-${item.id}`, translate('Remove'), () => onPatch({ tx: { items: visit.tx.items.filter((row) => row.id !== item.id) } }))}
              </View>
            ))}
            <Field value={txDraft} onChangeText={setTxDraft} placeholder={translate('e.g. IV fluids 100 ml, wound dressing')} accessibilityLabel={translate('Treatment given at the clinic')} testID="encounter-tx-input" />
            {addButton('encounter-add-tx', translate('Add'), addTx)}
          </View>
        ) : (
          readOnly(visit.tx.items.map((item) => item.description).join('; '))
        )}
      </VisitSection>

      <VisitSection id="rx" code="RX" title={translate('RX — Prescription')} done={visit.rx.items.length > 0}>
        {onPatch ? (
          <View style={styles.root}>
            {visit.rx.items.length === 0 ? <Text style={[styles.sectionBody, { color: theme.mutedForeground }]}>{translate('No medication prescribed yet.')}</Text> : null}
            {visit.rx.items.map((row) => (
              <View key={row.id} style={styles.rxRow}>
                {(
                  [
                    { key: 'medication', label: translate('Medication') },
                    { key: 'dose', label: translate('Dose') },
                    { key: 'route', label: translate('Route') },
                    { key: 'frequency', label: translate('Frequency') },
                    { key: 'duration', label: translate('Duration') },
                    { key: 'quantity', label: translate('Quantity') },
                    { key: 'instructions', label: translate('Instructions') },
                  ] as { key: RxKey; label: string }[]
                ).map(({ key, label }) => (
                  <Field
                    key={key}
                    label={label}
                    value={row[key] ?? ''}
                    onChangeText={(value) => onPatch({ rx: { items: visit.rx.items.map((item) => (item.id === row.id ? { ...item, [key]: value } : item)) } })}
                    accessibilityLabel={label}
                    testID={`encounter-rx-${key}-${row.id}`}
                  />
                ))}
                {removeButton(`encounter-rx-remove-${row.id}`, translate('Remove medication'), () => onPatch({ rx: { items: visit.rx.items.filter((item) => item.id !== row.id) } }))}
              </View>
            ))}
            {addButton('encounter-add-rx', translate('Add medication'), () =>
              onPatch({ rx: { items: [...visit.rx.items, { id: newId(), medication: '', dose: '', route: '', frequency: '', duration: '' }] } }),
            )}
          </View>
        ) : (
          readOnly(rxValue)
        )}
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

      {onPatch ? (
        <View style={styles.footer}>
          <Pressable testID="visit-review" accessibilityRole="button" onPress={() => setReviewing(true)} style={[styles.footerButton, { borderColor: theme.border }]}>
            <Text style={[styles.footerLabel, { color: theme.primary }]}>{translate('Review summary')}</Text>
          </Pressable>
          {onDiscard ? (
            <Pressable testID="visit-discard" accessibilityRole="button" onPress={() => setDiscarding(true)} style={[styles.footerButton, { borderColor: theme.border }]}>
              <Text style={[styles.footerLabel, { color: theme.destructive }]}>{translate('Discard visit')}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      <Sheet visible={reviewing} onClose={() => setReviewing(false)} title={translate('Review visit')}>
        <Text style={[styles.detail, { color: theme.mutedForeground }]}>
          {patient ? `${patient.name} · ` : ''}
          {formatClinicDate(visit.openedAt)}
        </Text>
        <ScrollView style={styles.reviewScroll} testID="review-summary">
          {summaryRows.map((row) => (
            <View key={row.label} style={styles.reviewRow}>
              <Text style={[styles.reviewLabel, { color: theme.foreground }]}>{row.label}</Text>
              <Text style={[styles.reviewValue, { color: theme.foreground }]}>{row.value || '—'}</Text>
            </View>
          ))}
        </ScrollView>
        <Pressable testID="review-share" accessibilityRole="button" onPress={shareSummary} style={[styles.footerButton, { borderColor: theme.border }]}>
          <Text style={[styles.footerLabel, { color: theme.primary }]}>{translate('Share summary')}</Text>
        </Pressable>
      </Sheet>

      <Sheet visible={discarding} onClose={() => setDiscarding(false)} title={translate('Discard visit')}>
        <Text style={[styles.sectionBody, { color: theme.foreground }]}>{translate('The visit and its linked attachments are removed from this computer.')}</Text>
        <View style={styles.footer}>
          <Pressable testID="visit-discard-cancel" accessibilityRole="button" onPress={() => setDiscarding(false)} style={[styles.footerButton, { borderColor: theme.border }]}>
            <Text style={[styles.footerLabel, { color: theme.foreground }]}>{translate('Keep editing')}</Text>
          </Pressable>
          <Pressable
            testID="visit-discard-confirm"
            accessibilityRole="button"
            onPress={() => {
              setDiscarding(false)
              onDiscard?.()
            }}
            style={[styles.footerButton, { borderColor: theme.border }]}
          >
            <Text style={[styles.footerLabel, { color: theme.destructive }]}>{translate('Discard visit')}</Text>
          </Pressable>
        </View>
      </Sheet>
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
  itemRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  itemText: { flex: 1, fontSize: 15 },
  rxRow: { gap: 8 },
  removeButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  removeLabel: { fontSize: 20, fontWeight: '700' },
  addButton: { minHeight: 44, borderWidth: 1, borderRadius: 10, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  addLabel: { fontSize: 15, fontWeight: '600' },
  footer: { flexDirection: 'row', gap: 8, marginTop: 12 },
  footerButton: { flex: 1, minHeight: 44, borderWidth: 1, borderRadius: 10, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  footerLabel: { fontSize: 15, fontWeight: '600' },
  reviewScroll: { maxHeight: 320 },
  reviewRow: { gap: 2, marginBottom: 8 },
  reviewLabel: { fontSize: 13, fontWeight: '700' },
  reviewValue: { fontSize: 15 },
})
