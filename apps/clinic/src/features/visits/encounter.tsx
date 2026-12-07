import { useState, type ReactNode } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { ClipboardListIcon } from '@solar-icons/react/linear/clipboard-list'
import { TrashBin2Icon } from '@solar-icons/react/linear/trash-bin-2'
import { DatePicker } from '@/shared/ui/patterns/date-picker'
import { Field, NativeSelect } from '@/shared/ui/patterns/fields'
import { Modal } from '@/shared/ui/patterns/modal'
import { useClinic } from '@/app/store/store'
import { formatDate, speciesLabel } from '@/shared/lib/format'
import { readEncounterLayout, saveEncounterLayout, type EncounterLayout } from '@/shared/lib/encounter-layout'
import type { Diagnosis, Patient, Visit } from '@/shared/domain/types'
import { FilesPanel } from '@/shared/ui/patterns/files-panel'
import { ReviewDialog } from './review-dialog'
import { Button } from '@/shared/ui/button'
import { Input } from '@/shared/ui/input'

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
  const [layout, setLayout] = useState<EncounterLayout>(readEncounterLayout)

  const patch = (part: Partial<Visit>) => dispatch({ type: 'visitPatch', visitId: visit.id, patch: part })

  const chooseLayout = (next: EncounterLayout) => {
    setLayout(next)
    saveEncounterLayout(next)
  }

  return (
    <div className="encounter" data-layout={layout} data-testid="encounter">
      <div className="encounter-header" data-testid="encounter-header">
        <div className="encounter-context">
          <h1 className="encounter-patient" data-testid="encounter-patient">{patient.name}</h1>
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
          <Button variant="ghost" type="button" onClick={onBackToProfile}>
            <Trans>Patient profile</Trans>
          </Button>
          <Button variant="outline" type="button" onClick={() => setDiscarding(true)}>
            <Trans>Discard visit</Trans>
          </Button>
          <Button type="button" data-testid="open-review" onClick={() => setReviewing(true)}>
            <ClipboardListIcon size={15} aria-hidden /> <Trans>Review</Trans>
          </Button>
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
        <Modal
          label={t`Discard visit`}
          title={<Trans>Discard visit</Trans>}
          subtitle={<Trans>The visit and its linked attachments are removed from this computer.</Trans>}
          onClose={() => setDiscarding(false)}
        >
          <div className="panel-footer">
            <Button variant="outline" type="button" onClick={() => setDiscarding(false)}>
              <Trans>Keep editing</Trans>
            </Button>
            <Button variant="destructive" type="button"
              onClick={() => {
                dispatch({ type: 'visitDiscard', visitId: visit.id })
                onCloseVisit()
              }}
            >
              <TrashBin2Icon size={15} aria-hidden /> <Trans>Discard visit</Trans>
            </Button>
          </div>
        </Modal>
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
      autoComplete="off"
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

/** The four PE measurements, rendered inline (sheet) or as a labelled grid (boxed). */
const Vitals = ({ layout, pe, onChange }: { layout: EncounterLayout; pe: Visit['pe']; onChange: (pe: Visit['pe']) => void }) => {
  const { t } = useLingui()
  const fields = [
    { key: 'weightKg', label: t`Weight (kg)`, short: 'Wt', unit: 'kg', id: 'pe-weight' },
    { key: 'tempC', label: t`Temp (°C)`, short: 'T', unit: '°C', id: 'pe-temp' },
    { key: 'heartRate', label: t`Heart rate`, short: 'HR', unit: 'bpm', id: 'pe-hr' },
    { key: 'respRate', label: t`Resp rate`, short: 'RR', unit: '/min', id: 'pe-rr' },
  ] satisfies { key: keyof Visit['pe']; label: string; short: string; unit: string; id: string }[]
  const set = (key: keyof Visit['pe'], value: string) => onChange({ ...pe, [key]: value })
  if (layout === 'sheet') {
    return (
      <div className="inline-vitals">
        {fields.map(({ key, label, short, unit }) => (
          <label className="inline-vital" key={key}>
            <span>{short}</span>
            <input inputMode="decimal" autoComplete="off" aria-label={label} value={pe[key]} onChange={(event) => set(key, event.target.value)} />
            <em>{unit}</em>
          </label>
        ))}
      </div>
    )
  }
  return (
    <div className="vitals-grid">
      {fields.map(({ key, label, id }) => (
        <Field label={label} htmlFor={id} key={key}>
          <Input id={id} inputMode="decimal" value={pe[key]} onChange={(event) => set(key, event.target.value)} />
        </Field>
      ))}
    </div>
  )
}

const FollowUpDate = ({ layout, visit, onPatch }: { layout: EncounterLayout; visit: Visit; onPatch: (part: Partial<Visit>) => void }) => {
  const { t } = useLingui()
  const setDate = (followUpDate: string) => onPatch({ plan: { ...visit.plan, followUpDate: followUpDate || undefined } })
  const picker = (
    <DatePicker
      id="plan-followup"
      className={layout === 'sheet' ? 'date-picker-compact' : undefined}
      label={t`Follow-up date (optional)`}
      value={visit.plan.followUpDate ?? ''}
      onChange={setDate}
      onClear={() => setDate('')}
    />
  )
  if (layout === 'sheet') {
    return (
      <div className="inline-date">
        <span>
          <Trans>Follow-up</Trans>
        </span>
        {picker}
      </div>
    )
  }
  return (
    <Field label={t`Follow-up date (optional)`} htmlFor="plan-followup">
      {picker}
    </Field>
  )
}

/** The "type a line, press Add" row shared by the diagnosis, treatment and RX editors. */
const AddRow = ({
  layout,
  value,
  onChange,
  onAdd,
  placeholder,
  ariaLabel,
  label,
  testId,
}: {
  layout: EncounterLayout
  value: string
  onChange: (value: string) => void
  onAdd: () => void
  placeholder: string
  ariaLabel: string
  label: ReactNode
  testId?: string
}) => (
  <div className="inline-add">
    <input
      className={layout === 'sheet' ? 'inline-input' : 'input'}
      value={value}
      aria-label={ariaLabel}
      placeholder={placeholder}
      autoComplete="off"
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={(event) => event.key === 'Enter' && onAdd()}
    />
    <button type="button" className={layout === 'sheet' ? 'inline-add-button' : 'button secondary'} data-testid={testId} onClick={onAdd}>
      {label}
    </button>
  </div>
)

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
      <AddRow
        layout={layout}
        value={description}
        onChange={setDescription}
        onAdd={add}
        ariaLabel={t`New diagnosis`}
        placeholder={t`e.g. Parasitic otitis externa`}
        label={<Trans>Add diagnosis</Trans>}
      />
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
                <TrashBin2Icon size={14} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      <AddRow
        layout={layout}
        value={value}
        onChange={setValue}
        onAdd={add}
        ariaLabel={t`Treatment given at the clinic`}
        placeholder={t`e.g. IV fluids 100 ml, wound dressing`}
        label={<Trans>Add</Trans>}
      />
    </>
  )
}

type RxRow = Visit['rx']['items'][number]
type RxKey = keyof RxRow

const RxEditor = ({ layout, visit, onPatch }: { layout: EncounterLayout; visit: Visit; onPatch: (part: Partial<Visit>) => void }) => {
  const { t } = useLingui()
  const rows = visit.rx.items
  // One column list drives both presentations and the boxed header.
  const columns = [
    { key: 'medication', label: t`Medication` },
    { key: 'dose', label: t`Dose` },
    { key: 'route', label: t`Route` },
    { key: 'frequency', label: t`Frequency` },
    { key: 'duration', label: t`Duration` },
    { key: 'quantity', label: t`Quantity`, compact: t`Qty` },
    { key: 'instructions', label: t`Instructions` },
  ] satisfies { key: RxKey; label: string; compact?: string }[]
  const text = (column: (typeof columns)[number]) => column.compact ?? column.label
  const patchRow = (id: string, key: RxKey, value: string) =>
    onPatch({ rx: { items: rows.map((row) => (row.id === id ? { ...row, [key]: value } : row)) } })
  const remove = (id: string) => onPatch({ rx: { items: rows.filter((row) => row.id !== id) } })
  const add = () =>
    onPatch({ rx: { items: [...rows, { id: crypto.randomUUID(), medication: '', dose: '', route: '', frequency: '', duration: '' }] } })
  const addButton = (
    <button type="button" className={layout === 'sheet' ? 'inline-add-button' : 'button secondary'} data-testid="add-rx" onClick={add}>
      <Trans>Add medication</Trans>
    </button>
  )
  const removeButton = (id: string) => (
    <button type="button" className="icon-button" aria-label={t`Remove medication`} onClick={() => remove(id)}>
      <TrashBin2Icon size={14} />
    </button>
  )

  return (
    <>
      {rows.length === 0 && (
        <p className="form-hint">
          <Trans>No medication prescribed yet.</Trans>
        </p>
      )}
      {rows.length > 0 && (
        <div className={layout === 'sheet' ? 'rx-lines' : 'rx-table'} data-testid="rx-table">
          {layout !== 'sheet' && (
            <div className="table-head">
              {columns.map((column) => (
                <span key={column.key}>{text(column)}</span>
              ))}
              <span aria-hidden />
            </div>
          )}
          {rows.map((row) => (
            <div key={row.id} className={layout === 'sheet' ? 'rx-line' : 'table-row rx-row'}>
              {columns.map((column) =>
                layout === 'sheet' ? (
                  <input
                    key={column.key}
                    className="inline-input"
                    aria-label={column.label}
                    placeholder={text(column)}
                    value={row[column.key] ?? ''}
                    onChange={(event) => patchRow(row.id, column.key, event.target.value)}
                  />
                ) : (
                  <Input
                    key={column.key}
                    aria-label={column.label}
                    value={row[column.key] ?? ''}
                    onChange={(event) => patchRow(row.id, column.key, event.target.value)}
                  />
                ),
              )}
              {removeButton(row.id)}
            </div>
          ))}
        </div>
      )}
      {addButton}
    </>
  )
}
