import { useState, type ReactNode } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { ClipboardList, Trash2 } from 'lucide-react'
import { Field, NativeSelect } from '@/shared/ui/patterns/fields'
import { useClinic } from '@/app/store/store'
import { formatDate, speciesLabel } from '@/shared/lib/format'
import type { Diagnosis, Patient, Visit } from '@/shared/domain/types'
import { FilesPanel } from '@/shared/ui/patterns/files-panel'
import { ReviewDialog } from './review-dialog'

/**
 * The clinical encounter (design-plan §6.3): one page, seven clearly
 * labelled sections — CC, Hx, PE, Assessment, TX, RX, Plan — with the
 * patient context visible and a section navigator for moving around. The
 * encounter saves continuously and stays editable; the review dialog is a
 * readable summary, and finishing the day's work is tracked on the
 * appointment (Complete), not by locking the record.
 *
 * Two interchangeable presentations share the same state and editors:
 * A — a boxed panel per section (the original shape); B — one continuous
 * sheet with a label gutter and borderless inline fields. The choice is a
 * per-device preference stored outside the clinic document.
 */

type EncounterLayout = 'boxed' | 'sheet'

const LAYOUT_KEY = 'vetcare:encounter-layout:v1'

const readLayout = (): EncounterLayout => {
  try {
    return localStorage.getItem(LAYOUT_KEY) === 'sheet' ? 'sheet' : 'boxed'
  } catch {
    // Storage can be blocked (private mode); fall back to the boxed layout.
    return 'boxed'
  }
}

const SECTION_ANCHORS = [
  ['cc', 'CC'],
  ['hx', 'Hx'],
  ['pe', 'PE'],
  ['assessment', 'A'],
  ['tx', 'TX'],
  ['rx', 'RX'],
  ['plan', 'Plan'],
] as const

interface EncounterProps {
  visit: Visit
  patient: Patient
  onBackToProfile: () => void
  /** Clears the session so the view falls back to the picker. */
  onCloseVisit: () => void
}

export const Encounter = ({ visit, patient, onBackToProfile, onCloseVisit }: EncounterProps) => {
  const { dispatch } = useClinic()
  const { t } = useLingui()
  const [reviewing, setReviewing] = useState(false)
  const [discarding, setDiscarding] = useState(false)
  const [layout, setLayout] = useState<EncounterLayout>(readLayout)

  const patch = (part: Partial<Visit>) => dispatch({ type: 'visitPatch', visitId: visit.id, patch: part })

  const chooseLayout = (next: EncounterLayout) => {
    setLayout(next)
    try {
      localStorage.setItem(LAYOUT_KEY, next)
    } catch {
      // The preference is cosmetic — a blocked storage API must not break
      // the encounter.
    }
  }

  return (
    <div className="encounter" data-layout={layout} data-testid="encounter">
      <div className="encounter-header" data-testid="encounter-header">
        <div className="encounter-context">
          <strong data-testid="encounter-patient">{patient.name}</strong>
          <span className="mono">{patient.mrn}</span>
          <span>
            {speciesLabel[patient.species]} · {patient.breed || '—'} · {patient.weightKg ? `${patient.weightKg} kg` : t`no weight`}
          </span>
          <span>{formatDate(visit.openedAt)}</span>
        </div>
        <div className="encounter-actions">
          <div className="segmented layout-switch" role="group" aria-label={t`Encounter layout`}>
            <button
              type="button"
              className={layout === 'boxed' ? 'active' : undefined}
              aria-pressed={layout === 'boxed'}
              data-testid="layout-boxed"
              onClick={() => chooseLayout('boxed')}
            >
              <Trans>A · Boxed</Trans>
            </button>
            <button
              type="button"
              className={layout === 'sheet' ? 'active' : undefined}
              aria-pressed={layout === 'sheet'}
              data-testid="layout-sheet"
              onClick={() => chooseLayout('sheet')}
            >
              <Trans>B · Sheet</Trans>
            </button>
          </div>
          <button type="button" className="button ghost" onClick={onBackToProfile}>
            <Trans>Patient profile</Trans>
          </button>
          <button type="button" className="button secondary" onClick={() => setDiscarding(true)}>
            <Trans>Discard visit</Trans>
          </button>
          <button type="button" className="button primary" data-testid="open-review" onClick={() => setReviewing(true)}>
            <ClipboardList size={15} /> <Trans>Review</Trans>
          </button>
        </div>
      </div>

      <nav className="section-nav" aria-label={t`Encounter sections`}>
        {SECTION_ANCHORS.map(([id, label]) => (
          <a key={id} href={`#section-${id}`}>
            {label}
          </a>
        ))}
      </nav>

      <div className={layout === 'sheet' ? 'encounter-sheet' : 'encounter-stack'}>
        {/* CC — chief complaint */}
        <Section layout={layout} id="cc" code="CC" title={t`CC — Chief complaint`}>
          <SectionText
            layout={layout}
            id="cc-input"
            label={t`Chief complaint`}
            rows={2}
            value={visit.cc}
            placeholder={t`Main reason for this visit`}
            onChange={(cc) => patch({ cc })}
            testId="cc-input"
          />
        </Section>

        {/* Hx — history */}
        <Section layout={layout} id="hx" code="Hx" title={t`Hx — History`}>
          <SectionText
            layout={layout}
            id="hx-input"
            label={t`History`}
            rows={4}
            value={visit.hx}
            placeholder={t`Present illness, onset, relevant background`}
            onChange={(hx) => patch({ hx })}
            testId="hx-input"
          />
        </Section>

        {/* PE — physical examination */}
        <Section layout={layout} id="pe" code="PE" title={t`PE — Physical examination`}>
          <Vitals layout={layout} pe={visit.pe} onChange={(pe) => patch({ pe })} />
          <SectionText
            layout={layout}
            id="pe-notes"
            label={t`Findings`}
            rows={3}
            value={visit.pe.notes}
            onChange={(notes) => patch({ pe: { ...visit.pe, notes } })}
            field
          />
        </Section>

        {/* Assessment */}
        <Section layout={layout} id="assessment" code="A" title={t`Assessment`}>
          <DiagnosisEditor layout={layout} visit={visit} onPatch={patch} />
          <SectionText
            layout={layout}
            id="assessment-notes"
            label={t`Clinical notes`}
            rows={3}
            value={visit.assessment.notes}
            onChange={(notes) => patch({ assessment: { ...visit.assessment, notes } })}
            field
          />
        </Section>

        {/* TX — treatment performed */}
        <Section layout={layout} id="tx" code="TX" title={t`TX — Treatment performed`}>
          <TxEditor layout={layout} visit={visit} onPatch={patch} />
        </Section>

        {/* RX — prescription */}
        <Section layout={layout} id="rx" code="RX" title={t`RX — Prescription`}>
          <RxEditor layout={layout} visit={visit} onPatch={patch} />
        </Section>

        {/* Plan */}
        <Section layout={layout} id="plan" code="Plan" title={t`Plan`}>
          <SectionText
            layout={layout}
            id="plan-text"
            label={t`Next steps, owner instructions`}
            rows={3}
            value={visit.plan.text}
            onChange={(text) => patch({ plan: { ...visit.plan, text } })}
            testId="plan-input"
            field
          />
          <FollowUpDate layout={layout} visit={visit} onPatch={patch} />
        </Section>

        {/* Photos attached to this patient / visit */}
        <Section layout={layout} id="photos" code="Files" title={t`Photos & documents`}>
          <FilesPanel patient={patient} visits={[visit]} defaultVisitId={visit.id} />
        </Section>
      </div>

      {reviewing && <ReviewDialog visit={visit} patient={patient} onClose={() => setReviewing(false)} />}
      {discarding && (
        <div className="modal-backdrop" onClick={(event) => event.target === event.currentTarget && setDiscarding(false)}>
          <div className="modal" role="dialog" aria-modal="true" aria-label={t`Discard visit`}>
            <div className="form-heading">
              <div>
                <strong>
                  <Trans>Discard visit</Trans>
                </strong>
                <span>
                  <Trans>The visit and its linked attachments are removed from this computer.</Trans>
                </span>
              </div>
            </div>
            <div className="panel-footer">
              <button type="button" className="button secondary" onClick={() => setDiscarding(false)}>
                <Trans>Keep editing</Trans>
              </button>
              <button
                type="button"
                className="button destructive"
                onClick={() => {
                  dispatch({ type: 'visitDiscard', visitId: visit.id })
                  onCloseVisit()
                }}
              >
                <Trash2 size={15} /> <Trans>Discard visit</Trans>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

/** One encounter section — a boxed panel (A) or a sheet row (B). */
const Section = ({ layout, id, code, title, children }: { layout: EncounterLayout; id: string; code: string; title: string; children: ReactNode }) => {
  if (layout === 'sheet') {
    return (
      <section id={`section-${id}`} className="sheet-section" aria-label={title}>
        <h2 className="sheet-label" title={title}>
          {code}
        </h2>
        <div className="sheet-body">{children}</div>
      </section>
    )
  }
  return (
    <section id={`section-${id}`} className="panel encounter-section">
      <h2>{title}</h2>
      {children}
    </section>
  )
}

interface SectionTextProps {
  layout: EncounterLayout
  id: string
  label: string
  rows: number
  value: string
  placeholder?: string
  onChange: (value: string) => void
  testId?: string
  /** Boxed layout only: show the visible field label above the control. */
  field?: boolean
}

const SectionText = ({ layout, id, label, rows, value, placeholder, onChange, testId, field = false }: SectionTextProps) => {
  const control = (
    <textarea
      id={id}
      className={layout === 'sheet' ? 'inline-textarea' : 'input'}
      rows={rows}
      value={value}
      aria-label={label}
      placeholder={placeholder}
      data-testid={testId}
      onChange={(event) => onChange(event.target.value)}
    />
  )
  if (layout === 'sheet' || !field) return control
  return (
    <Field label={label} htmlFor={id}>
      {control}
    </Field>
  )
}

const Vitals = ({ layout, pe, onChange }: { layout: EncounterLayout; pe: Visit['pe']; onChange: (pe: Visit['pe']) => void }) => {
  const { t } = useLingui()
  if (layout === 'sheet') {
    return (
      <div className="inline-vitals">
        <InlineVital label="Wt" unit="kg" ariaLabel={t`Weight (kg)`} value={pe.weightKg} onChange={(weightKg) => onChange({ ...pe, weightKg })} />
        <InlineVital label="T" unit="°C" ariaLabel={t`Temp (°C)`} value={pe.tempC} onChange={(tempC) => onChange({ ...pe, tempC })} />
        <InlineVital label="HR" unit="bpm" ariaLabel={t`Heart rate`} value={pe.heartRate} onChange={(heartRate) => onChange({ ...pe, heartRate })} />
        <InlineVital label="RR" unit="/min" ariaLabel={t`Resp rate`} value={pe.respRate} onChange={(respRate) => onChange({ ...pe, respRate })} />
      </div>
    )
  }
  return (
    <div className="vitals-grid">
      <VitalInput label={t`Weight (kg)`} id="pe-weight" value={pe.weightKg} onChange={(weightKg) => onChange({ ...pe, weightKg })} />
      <VitalInput label={t`Temp (°C)`} id="pe-temp" value={pe.tempC} onChange={(tempC) => onChange({ ...pe, tempC })} />
      <VitalInput label={t`Heart rate`} id="pe-hr" value={pe.heartRate} onChange={(heartRate) => onChange({ ...pe, heartRate })} />
      <VitalInput label={t`Resp rate`} id="pe-rr" value={pe.respRate} onChange={(respRate) => onChange({ ...pe, respRate })} />
    </div>
  )
}

const InlineVital = ({ label, unit, ariaLabel, value, onChange }: { label: string; unit: string; ariaLabel: string; value: string; onChange: (value: string) => void }) => (
  <label className="inline-vital">
    <span>{label}</span>
    <input inputMode="decimal" aria-label={ariaLabel} value={value} onChange={(event) => onChange(event.target.value)} />
    <em>{unit}</em>
  </label>
)

const VitalInput = ({ label, id, value, onChange }: { label: string; id: string; value: string; onChange: (value: string) => void }) => (
  <Field label={label} htmlFor={id}>
    <input id={id} className="input" inputMode="decimal" value={value} onChange={(event) => onChange(event.target.value)} />
  </Field>
)

const FollowUpDate = ({ layout, visit, onPatch }: { layout: EncounterLayout; visit: Visit; onPatch: (part: Partial<Visit>) => void }) => {
  const { t } = useLingui()
  const input = (
    <input
      id="plan-followup"
      type="date"
      className={layout === 'sheet' ? 'inline-date-input' : 'input'}
      value={visit.plan.followUpDate ?? ''}
      aria-label={t`Follow-up date (optional)`}
      onChange={(event) => onPatch({ plan: { ...visit.plan, followUpDate: event.target.value || undefined } })}
    />
  )
  if (layout === 'sheet') {
    return (
      <label className="inline-date">
        <Trans>Follow-up</Trans>
        {input}
      </label>
    )
  }
  return (
    <Field label={t`Follow-up date (optional)`} htmlFor="plan-followup">
      {input}
    </Field>
  )
}

const DiagnosisEditor = ({ layout, visit, onPatch }: { layout: EncounterLayout; visit: Visit; onPatch: (part: Partial<Visit>) => void }) => {
  const { t } = useLingui()
  const [description, setDescription] = useState('')
  const diagnoses = visit.assessment.diagnoses
  const add = () => {
    if (!description.trim()) return
    onPatch({ assessment: { ...visit.assessment, diagnoses: [...diagnoses, { id: crypto.randomUUID(), description: description.trim(), status: 'provisional' }] } })
    setDescription('')
  }
  return (
    <>
      {diagnoses.length > 0 && (
        <ul className={layout === 'sheet' ? 'inline-list' : 'diagnosis-list'}>
          {diagnoses.map((diagnosis) => (
            <li key={diagnosis.id}>
              <NativeSelect
                className="diagnosis-status"
                aria-label={t`Diagnosis status`}
                value={diagnosis.status}
                onChange={(event) =>
                  onPatch({
                    assessment: {
                      ...visit.assessment,
                      diagnoses: diagnoses.map((d) => (d.id === diagnosis.id ? { ...d, status: event.target.value as Diagnosis['status'] } : d)),
                    },
                  })
                }
              >
                <option value="provisional">{t`provisional`}</option>
                <option value="confirmed">{t`confirmed`}</option>
              </NativeSelect>
              <span>{diagnosis.description}</span>
              <button
                type="button"
                className="icon-button"
                aria-label={t`Remove diagnosis`}
                onClick={() => onPatch({ assessment: { ...visit.assessment, diagnoses: diagnoses.filter((d) => d.id !== diagnosis.id) } })}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="inline-add">
        <input
          className={layout === 'sheet' ? 'inline-input' : 'input'}
          value={description}
          aria-label={t`New diagnosis`}
          placeholder={t`e.g. Parasitic otitis externa`}
          onChange={(event) => setDescription(event.target.value)}
          onKeyDown={(event) => event.key === 'Enter' && add()}
        />
        <button type="button" className={layout === 'sheet' ? 'inline-add-button' : 'button secondary'} onClick={add}>
          <Trans>Add diagnosis</Trans>
        </button>
      </div>
    </>
  )
}

const TxEditor = ({ layout, visit, onPatch }: { layout: EncounterLayout; visit: Visit; onPatch: (part: Partial<Visit>) => void }) => {
  const { t } = useLingui()
  const [value, setValue] = useState('')
  const items = visit.tx.items
  const add = () => {
    if (!value.trim()) return
    onPatch({ tx: { items: [...items, { id: crypto.randomUUID(), description: value.trim() }] } })
    setValue('')
  }
  return (
    <>
      {items.length > 0 && (
        <ul className={layout === 'sheet' ? 'inline-list' : 'item-list'}>
          {items.map((item) => (
            <li key={item.id}>
              <span>{item.description}</span>
              <button type="button" className="icon-button" aria-label={t`Remove`} onClick={() => onPatch({ tx: { items: items.filter((i) => i.id !== item.id) } })}>
                <Trash2 size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="inline-add">
        <input
          className={layout === 'sheet' ? 'inline-input' : 'input'}
          value={value}
          aria-label={t`Treatment given at the clinic`}
          placeholder={t`e.g. IV fluids 100 ml, wound dressing`}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={(event) => event.key === 'Enter' && add()}
        />
        <button type="button" className={layout === 'sheet' ? 'inline-add-button' : 'button secondary'} onClick={add}>
          <Trans>Add</Trans>
        </button>
      </div>
    </>
  )
}

const RxEditor = ({ layout, visit, onPatch }: { layout: EncounterLayout; visit: Visit; onPatch: (part: Partial<Visit>) => void }) => {
  const { t } = useLingui()
  const rows = visit.rx.items
  const remove = (id: string) => onPatch({ rx: { items: rows.filter((row) => row.id !== id) } })
  const patchRow = (id: string, changes: Partial<Visit['rx']['items'][number]>) =>
    onPatch({ rx: { items: rows.map((row) => (row.id === id ? { ...row, ...changes } : row)) } })
  const add = () =>
    onPatch({ rx: { items: [...rows, { id: crypto.randomUUID(), medication: '', dose: '', route: '', frequency: '', duration: '' }] } })
  const addButton = (
    <button type="button" className={layout === 'sheet' ? 'inline-add-button' : 'button secondary'} data-testid="add-rx" onClick={add}>
      <Trans>Add medication</Trans>
    </button>
  )

  if (rows.length === 0) {
    return (
      <>
        <p className="form-hint">
          <Trans>No medication prescribed yet.</Trans>
        </p>
        {addButton}
      </>
    )
  }

  if (layout === 'sheet') {
    return (
      <>
        <div className="rx-lines" data-testid="rx-table">
          {rows.map((row) => (
            <div key={row.id} className="rx-line">
              <input className="inline-input" aria-label={t`Medication`} placeholder={t`Medication`} value={row.medication} onChange={(e) => patchRow(row.id, { medication: e.target.value })} />
              <input className="inline-input" aria-label={t`Dose`} placeholder={t`Dose`} value={row.dose} onChange={(e) => patchRow(row.id, { dose: e.target.value })} />
              <input className="inline-input" aria-label={t`Route`} placeholder={t`Route`} value={row.route} onChange={(e) => patchRow(row.id, { route: e.target.value })} />
              <input className="inline-input" aria-label={t`Frequency`} placeholder={t`Frequency`} value={row.frequency} onChange={(e) => patchRow(row.id, { frequency: e.target.value })} />
              <input className="inline-input" aria-label={t`Duration`} placeholder={t`Duration`} value={row.duration} onChange={(e) => patchRow(row.id, { duration: e.target.value })} />
              <input className="inline-input" aria-label={t`Quantity`} placeholder={t`Qty`} value={row.quantity ?? ''} onChange={(e) => patchRow(row.id, { quantity: e.target.value })} />
              <input className="inline-input" aria-label={t`Instructions`} placeholder={t`Instructions`} value={row.instructions ?? ''} onChange={(e) => patchRow(row.id, { instructions: e.target.value })} />
              <button type="button" className="icon-button" aria-label={t`Remove medication`} onClick={() => remove(row.id)}>
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>
        {addButton}
      </>
    )
  }

  return (
    <>
      <div className="rx-table" data-testid="rx-table">
        <div className="table-head">
          <span>{t`Medication`}</span>
          <span>{t`Dose`}</span>
          <span>{t`Route`}</span>
          <span>{t`Frequency`}</span>
          <span>{t`Duration`}</span>
          <span>{t`Qty`}</span>
          <span>{t`Instructions`}</span>
          <span aria-hidden />
        </div>
        {rows.map((row) => (
          <div key={row.id} className="table-row rx-row">
            <input className="input" aria-label={t`Medication`} value={row.medication} onChange={(e) => patchRow(row.id, { medication: e.target.value })} />
            <input className="input" aria-label={t`Dose`} value={row.dose} onChange={(e) => patchRow(row.id, { dose: e.target.value })} />
            <input className="input" aria-label={t`Route`} value={row.route} onChange={(e) => patchRow(row.id, { route: e.target.value })} />
            <input className="input" aria-label={t`Frequency`} value={row.frequency} onChange={(e) => patchRow(row.id, { frequency: e.target.value })} />
            <input className="input" aria-label={t`Duration`} value={row.duration} onChange={(e) => patchRow(row.id, { duration: e.target.value })} />
            <input className="input" aria-label={t`Quantity`} value={row.quantity ?? ''} onChange={(e) => patchRow(row.id, { quantity: e.target.value })} />
            <input className="input" aria-label={t`Instructions`} value={row.instructions ?? ''} onChange={(e) => patchRow(row.id, { instructions: e.target.value })} />
            <button type="button" className="icon-button" aria-label={t`Remove medication`} onClick={() => remove(row.id)}>
              <Trash2 size={14} />
            </button>
          </div>
        ))}
      </div>
      {addButton}
    </>
  )
}
