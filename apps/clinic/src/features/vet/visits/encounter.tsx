import { useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { ClipboardList, Trash2 } from 'lucide-react'
import { Field, NativeSelect, Pill, ReadOnlyNote } from '@/components/patterns/fields'
import { useClinic } from '@/lib/vet/store'
import { formatDate, speciesLabel } from '@/lib/vet/format'
import type { Diagnosis, Patient, Visit } from '@/lib/vet/types'
import { FilesPanel } from '../patients/files-panel'
import { VisitStatusPill } from '../patients/profile'
import { ReviewDialog } from './review-dialog'

/**
 * The clinical encounter (design-plan §6.3): one page, seven clearly
 * labelled sections — CC, Hx, PE, Assessment, TX, RX, Plan — with the
 * patient context visible and a section navigator for moving around. Drafts
 * save continuously; finalization is a deliberate act from the review
 * dialog and makes the record read-only.
 */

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
  const readonly = visit.status === 'finalized'

  const patch = (part: Partial<Visit>) => dispatch({ type: 'visitPatch', visitId: visit.id, patch: part })

  return (
    <div className="encounter">
      <div className="encounter-header" data-testid="encounter-header">
        <div className="encounter-context">
          <strong data-testid="encounter-patient">{patient.name}</strong>
          <span className="mono">{patient.mrn}</span>
          <span>
            {speciesLabel[patient.species]} · {patient.breed || '—'} · {patient.weightKg ? `${patient.weightKg} kg` : t`no weight`}
          </span>
          <span>{formatDate(visit.openedAt)}</span>
          <VisitStatusPill visit={visit} />
        </div>
        <div className="encounter-actions">
          <button type="button" className="button ghost" onClick={onBackToProfile}>
            <Trans>Patient profile</Trans>
          </button>
          {!readonly && (
            <>
              <button type="button" className="button secondary" onClick={() => setDiscarding(true)}>
                <Trans>Discard draft</Trans>
              </button>
              <button type="button" className="button primary" data-testid="open-review" onClick={() => setReviewing(true)}>
                <ClipboardList size={15} /> <Trans>Review & finalize</Trans>
              </button>
            </>
          )}
        </div>
      </div>

      {!readonly && (
        <nav className="section-nav" aria-label={t`Encounter sections`}>
          {SECTION_ANCHORS.map(([id, label]) => (
            <a key={id} href={`#section-${id}`}>
              {label}
            </a>
          ))}
        </nav>
      )}

      {readonly && (
        <ReadOnlyNote
          reason={t`This record was finalized on ${visit.finalizedAt ? formatDate(visit.finalizedAt) : ''} and is read-only. Corrections go in a new visit — the amendment policy is pending validation.`}
        />
      )}

      {/* CC — chief complaint */}
      <section id="section-cc" className="panel encounter-section">
        <h2>
          <Trans>CC — Chief complaint</Trans>
        </h2>
        {readonly ? <ReadText value={visit.cc} /> : (
          <textarea
            className="input"
            rows={2}
            value={visit.cc}
            aria-label={t`Chief complaint`}
            data-testid="cc-input"
            placeholder={t`Main reason for this visit`}
            onChange={(event) => patch({ cc: event.target.value })}
          />
        )}
      </section>

      {/* Hx — history */}
      <section id="section-hx" className="panel encounter-section">
        <h2>
          <Trans>Hx — History</Trans>
        </h2>
        {readonly ? <ReadText value={visit.hx} /> : (
          <textarea
            className="input"
            rows={4}
            value={visit.hx}
            aria-label={t`History`}
            data-testid="hx-input"
            placeholder={t`Present illness, onset, relevant background`}
            onChange={(event) => patch({ hx: event.target.value })}
          />
        )}
      </section>

      {/* PE — physical examination */}
      <section id="section-pe" className="panel encounter-section">
        <h2>
          <Trans>PE — Physical examination</Trans>
        </h2>
        {readonly ? (
          <>
            <div className="vitals-grid">
              <Vital label={t`Weight (kg)`} value={visit.pe.weightKg} />
              <Vital label={t`Temp (°C)`} value={visit.pe.tempC} />
              <Vital label={t`Heart rate`} value={visit.pe.heartRate} />
              <Vital label={t`Resp rate`} value={visit.pe.respRate} />
            </div>
            <ReadText value={visit.pe.notes} />
          </>
        ) : (
          <>
            <div className="vitals-grid">
              <VitalInput label={t`Weight (kg)`} id="pe-weight" value={visit.pe.weightKg} onChange={(weightKg) => patch({ pe: { ...visit.pe, weightKg } })} />
              <VitalInput label={t`Temp (°C)`} id="pe-temp" value={visit.pe.tempC} onChange={(tempC) => patch({ pe: { ...visit.pe, tempC } })} />
              <VitalInput label={t`Heart rate`} id="pe-hr" value={visit.pe.heartRate} onChange={(heartRate) => patch({ pe: { ...visit.pe, heartRate } })} />
              <VitalInput label={t`Resp rate`} id="pe-rr" value={visit.pe.respRate} onChange={(respRate) => patch({ pe: { ...visit.pe, respRate } })} />
            </div>
            <Field label={t`Findings`} htmlFor="pe-notes">
              <textarea id="pe-notes" className="input" rows={3} value={visit.pe.notes} onChange={(event) => patch({ pe: { ...visit.pe, notes: event.target.value } })} />
            </Field>
          </>
        )}
      </section>

      {/* Assessment */}
      <section id="section-assessment" className="panel encounter-section">
        <h2>
          <Trans>Assessment</Trans>
        </h2>
        {readonly ? (
          <>
            <ul className="diagnosis-list">
              {visit.assessment.diagnoses.map((diagnosis) => (
                <li key={diagnosis.id}>
                  <Pill tone={diagnosis.status === 'confirmed' ? 'ok' : 'info'}>{diagnosis.status === 'confirmed' ? t`confirmed` : t`provisional`}</Pill> {diagnosis.description}
                </li>
              ))}
            </ul>
            <ReadText value={visit.assessment.notes} />
          </>
        ) : (
          <>
            <DiagnosisEditor visit={visit} onPatch={patch} />
            <Field label={t`Clinical notes`} htmlFor="assessment-notes">
              <textarea
                id="assessment-notes"
                className="input"
                rows={3}
                value={visit.assessment.notes}
                onChange={(event) => patch({ assessment: { ...visit.assessment, notes: event.target.value } })}
              />
            </Field>
          </>
        )}
      </section>

      {/* TX — treatment performed */}
      <section id="section-tx" className="panel encounter-section">
        <h2>
          <Trans>TX — Treatment performed</Trans>
        </h2>
        {readonly ? (
          <ul className="item-list">
            {visit.tx.items.length === 0 ? <li>—</li> : visit.tx.items.map((item) => <li key={item.id}>{item.description}</li>)}
          </ul>
        ) : (
          <RowEditor
            label={t`Treatment given at the clinic`}
            items={visit.tx.items.map((item) => ({ id: item.id, primary: item.description }))}
            placeholder={t`e.g. IV fluids 100 ml, wound dressing`}
            onAdd={(description) => patch({ tx: { items: [...visit.tx.items, { id: crypto.randomUUID(), description }] } })}
            onRemove={(id) => patch({ tx: { items: visit.tx.items.filter((item) => item.id !== id) } })}
          />
        )}
      </section>

      {/* RX — prescription */}
      <section id="section-rx" className="panel encounter-section">
        <h2>
          <Trans>RX — Prescription</Trans>
        </h2>
        {visit.rx.items.length === 0 ? (
          <p className="form-hint">{readonly ? <Trans>No medication prescribed.</Trans> : <Trans>No medication prescribed yet.</Trans>}</p>
        ) : (
          <div className="rx-table" data-testid="rx-table">
            <div className="table-head">
              <span>{t`Medication`}</span>
              <span>{t`Dose`}</span>
              <span>{t`Route`}</span>
              <span>{t`Frequency`}</span>
              <span>{t`Duration`}</span>
              <span>{t`Qty`}</span>
              <span>{t`Instructions`}</span>
              {!readonly && <span aria-hidden />}
            </div>
            {visit.rx.items.map((row) => (
              <div key={row.id} className="table-row rx-row">
                {readonly ? (
                  <>
                    <strong>{row.medication}</strong>
                    <span>{row.dose || '—'}</span>
                    <span>{row.route || '—'}</span>
                    <span>{row.frequency || '—'}</span>
                    <span>{row.duration || '—'}</span>
                    <span>{row.quantity || '—'}</span>
                    <span>{row.instructions || '—'}</span>
                  </>
                ) : (
                  <>
                    <input className="input" aria-label={t`Medication`} value={row.medication} onChange={(e) => patchRxRow(visit, row.id, { medication: e.target.value }, patch)} />
                    <input className="input" aria-label={t`Dose`} value={row.dose} onChange={(e) => patchRxRow(visit, row.id, { dose: e.target.value }, patch)} />
                    <input className="input" aria-label={t`Route`} value={row.route} onChange={(e) => patchRxRow(visit, row.id, { route: e.target.value }, patch)} />
                    <input className="input" aria-label={t`Frequency`} value={row.frequency} onChange={(e) => patchRxRow(visit, row.id, { frequency: e.target.value }, patch)} />
                    <input className="input" aria-label={t`Duration`} value={row.duration} onChange={(e) => patchRxRow(visit, row.id, { duration: e.target.value }, patch)} />
                    <input className="input" aria-label={t`Quantity`} value={row.quantity ?? ''} onChange={(e) => patchRxRow(visit, row.id, { quantity: e.target.value }, patch)} />
                    <input className="input" aria-label={t`Instructions`} value={row.instructions ?? ''} onChange={(e) => patchRxRow(visit, row.id, { instructions: e.target.value }, patch)} />
                    <button type="button" className="icon-button" aria-label={t`Remove medication`} onClick={() => patch({ rx: { items: visit.rx.items.filter((item) => item.id !== row.id) } })}>
                      <Trash2 size={14} />
                    </button>
                  </>
                )}
              </div>
            ))}
          </div>
        )}
        {!readonly && (
          <button type="button" className="button secondary" data-testid="add-rx" onClick={() => patch({ rx: { items: [...visit.rx.items, { id: crypto.randomUUID(), medication: '', dose: '', route: '', frequency: '', duration: '' }] } })}>
            <Trans>Add medication</Trans>
          </button>
        )}
      </section>

      {/* Plan */}
      <section id="section-plan" className="panel encounter-section">
        <h2>
          <Trans>Plan</Trans>
        </h2>
        {readonly ? (
          <>
            <ReadText value={visit.plan.text} />
            {visit.plan.followUpDate && (
              <p className="form-hint">
                <Trans>Follow-up: {formatDate(visit.plan.followUpDate)}</Trans>
              </p>
            )}
          </>
        ) : (
          <>
            <Field label={t`Next steps, owner instructions`} htmlFor="plan-text">
              <textarea id="plan-text" className="input" rows={3} value={visit.plan.text} data-testid="plan-input" onChange={(event) => patch({ plan: { ...visit.plan, text: event.target.value } })} />
            </Field>
            <Field label={t`Follow-up date (optional)`} htmlFor="plan-followup">
              <input
                id="plan-followup"
                type="date"
                className="input"
                value={visit.plan.followUpDate ?? ''}
                onChange={(event) => patch({ plan: { ...visit.plan, followUpDate: event.target.value || undefined } })}
              />
            </Field>
          </>
        )}
      </section>

      {/* Photos attached to this patient / visit */}
      <section id="section-photos" className="panel encounter-section">
        <h2>
          <Trans>Photos & documents</Trans>
        </h2>
        <FilesPanel patient={patient} visits={[visit]} defaultVisitId={visit.id} />
      </section>

      {reviewing && <ReviewDialog visit={visit} patient={patient} onClose={() => setReviewing(false)} onFinalized={onCloseVisit} />}
      {discarding && (
        <div className="modal-backdrop" onClick={(event) => event.target === event.currentTarget && setDiscarding(false)}>
          <div className="modal" role="dialog" aria-modal="true" aria-label={t`Discard draft visit`}>
            <div className="form-heading">
              <div>
                <strong>
                  <Trans>Discard draft visit</Trans>
                </strong>
                <span>
                  <Trans>The draft and its linked attachments are removed from this computer.</Trans>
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
                <Trash2 size={15} /> <Trans>Discard draft</Trans>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

const patchRxRow = (visit: Visit, id: string, changes: Partial<Visit['rx']['items'][number]>, patch: (part: Partial<Visit>) => void) => {
  patch({ rx: { items: visit.rx.items.map((row) => (row.id === id ? { ...row, ...changes } : row)) } })
}

const Vital = ({ label, value }: { label: string; value: string }) => (
  <div className="vital">
    <small>{label}</small>
    <strong>{value || '—'}</strong>
  </div>
)

const VitalInput = ({ label, id, value, onChange }: { label: string; id: string; value: string; onChange: (value: string) => void }) => (
  <Field label={label} htmlFor={id}>
    <input id={id} className="input" inputMode="decimal" value={value} onChange={(event) => onChange(event.target.value)} />
  </Field>
)

/** Read-only text that shows a dash instead of an empty gap. */
const ReadText = ({ value }: { value: string }) =>
  value ? <p className="read-text">{value}</p> : <p className="read-text is-empty">—</p>

const DiagnosisEditor = ({ visit, onPatch }: { visit: Visit; onPatch: (part: Partial<Visit>) => void }) => {
  const { t } = useLingui()
  const [description, setDescription] = useState('')
  const diagnoses = visit.assessment.diagnoses
  return (
    <>
      {diagnoses.length > 0 && (
        <ul className="diagnosis-list">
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
          className="input"
          value={description}
          aria-label={t`New diagnosis`}
          placeholder={t`e.g. Parasitic otitis externa`}
          onChange={(event) => setDescription(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && description.trim()) {
              onPatch({ assessment: { ...visit.assessment, diagnoses: [...diagnoses, { id: crypto.randomUUID(), description: description.trim(), status: 'provisional' }] } })
              setDescription('')
            }
          }}
        />
        <button
          type="button"
          className="button secondary"
          onClick={() => {
            if (!description.trim()) return
            onPatch({ assessment: { ...visit.assessment, diagnoses: [...diagnoses, { id: crypto.randomUUID(), description: description.trim(), status: 'provisional' }] } })
            setDescription('')
          }}
        >
          <Trans>Add diagnosis</Trans>
        </button>
      </div>
    </>
  )
}

interface RowEditorProps {
  label: string
  items: Array<{ id: string; primary: string }>
  placeholder: string
  onAdd: (value: string) => void
  onRemove: (id: string) => void
}

/** Add/remove list for TX rows. */
const RowEditor = ({ label, items, placeholder, onAdd, onRemove }: RowEditorProps) => {
  const { t } = useLingui()
  const [value, setValue] = useState('')
  return (
    <>
      {items.length > 0 && (
        <ul className="item-list">
          {items.map((item) => (
            <li key={item.id}>
              <span>{item.primary}</span>
              <button type="button" className="icon-button" aria-label={t`Remove`} onClick={() => onRemove(item.id)}>
                <Trash2 size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="inline-add">
        <input className="input" value={value} aria-label={label} placeholder={placeholder} onChange={(event) => setValue(event.target.value)} />
        <button
          type="button"
          className="button secondary"
          onClick={() => {
            if (!value.trim()) return
            onAdd(value.trim())
            setValue('')
          }}
        >
          <Trans>Add</Trans>
        </button>
      </div>
    </>
  )
}
