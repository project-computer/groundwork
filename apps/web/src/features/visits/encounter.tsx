import { useRef, useState, type ClipboardEvent, type ReactNode } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { ArrowLeftIcon } from '@solar-icons/react/linear/arrow-left'
import { CalendarIcon } from '@solar-icons/react/linear/calendar'
import { CheckCircleIcon } from '@solar-icons/react/linear/check-circle'
import { ClipboardListIcon } from '@solar-icons/react/linear/clipboard-list'
import { LoaderIcon } from '@solar-icons/react/linear/loader'
import { TrashBin2Icon } from '@solar-icons/react/linear/trash-bin-2'
import { DatePicker } from '@/shared/ui/patterns/date-picker'
import { Field, Pill } from '@/shared/ui/patterns/fields'
import { Modal } from '@/shared/ui/patterns/modal'
import { reducer, useClinic, useVisitLifecycle } from '@/app/store/store'
import { formatDate, formatClinicTime, formatTime, initials, speciesLabel } from '@/shared/lib/format'
import { applyEncounterText, insertEncounterImage, serializeEncounterText } from '@/shared/lib/encounter-text'
import { hasNoteImages, insertTextAt, noteImageIds } from '@/shared/lib/note-images'
import { readEncounterLayout, saveEncounterLayout, type EncounterLayout } from '@/shared/lib/encounter-layout'
import { deletePhoto } from '@/shared/api/photos'
import type { Attachment, Diagnosis, Patient, Visit } from '@/shared/domain/types'
import { FilesPanel } from '@/shared/ui/patterns/files-panel'
import { InlineNoteContent } from '@/shared/ui/patterns/note-content'
import { ReviewDialog } from './review-dialog'
import { clipboardImageFiles, usePastedImages, type PasteImagesResult } from './use-pasted-images'
import { Button } from '@/shared/ui/button'
import { Input } from '@/shared/ui/input'
import { Select, type SelectOption } from '@/shared/ui/select'

type PasteImages = (files: File[], caption: string) => Promise<PasteImagesResult>

const NO_ATTACHMENTS: Attachment[] = []

/**
 * The clinical encounter (design-plan §6.3): one page, seven clearly
 * labelled sections — CC, Hx, PE, Assessment, TX, RX, Plan — with the
 * patient context visible and a section index to jump between them. The
 * encounter saves continuously and stays editable; the review dialog is a
 * readable summary, and finishing the day's work is tracked on the
 * appointment (Complete), not by locking the record.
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

type SectionId = (typeof SECTION_ANCHORS)[number][0] | 'photos'

interface SectionDef {
  id: SectionId
  code: string
  title: string
  /** Content is present — shown as a tick in the section index. */
  done: boolean
  body: ReactNode
}

export const Encounter = ({ visit, patient, onBackToProfile, onCloseVisit }: EncounterProps) => {
  const { data, dispatch, session } = useClinic()
  const { t } = useLingui()
  const lifecycle = useVisitLifecycle()
  const [reviewing, setReviewing] = useState(false)
  const [discarding, setDiscarding] = useState(false)
  const [layout, setLayout] = useState<EncounterLayout>(readEncounterLayout)
  const [finalizing, setFinalizing] = useState(false)
  const [finalizeBusy, setFinalizeBusy] = useState(false)
  const [finalizeError, setFinalizeError] = useState<string | null>(null)
  const [amending, setAmending] = useState(false)
  const locked = visit.status === 'finalized'
  const amendments = visit.amendments ?? []
  const pasteImages = usePastedImages(patient.id, visit.id)
  const attachments = data.attachments

  const patch = (part: Partial<Visit>) => {
    if (!locked) dispatch({ type: 'visitPatch', visitId: visit.id, patch: part })
  }
  const requestFinalize = () => {
    setFinalizeError(null)
    setFinalizing(true)
  }
  const confirmFinalize = () => {
    if (finalizeBusy) return
    setFinalizeBusy(true)
    setFinalizeError(null)
    void lifecycle.finalize(visit.id).then((result) => {
      setFinalizeBusy(false)
      if (result.ok) setFinalizing(false)
      else setFinalizeError(result.message ?? t`The visit could not be finalized.`)
    })
  }

  const chooseLayout = (next: EncounterLayout) => {
    setLayout(next)
    saveEncounterLayout(next)
  }

  const sections: SectionDef[] = [
    {
      id: 'cc',
      code: 'CC',
      title: t`CC — Chief complaint`,
      done: visit.cc.trim() !== '',
      body: (
        <SectionText
          id="cc-input"
          label={t`Chief complaint`}
          rows={2}
          value={visit.cc}
          placeholder={t`Main reason for this visit`}
          onChange={(cc) => patch({ cc })}
          readOnly={locked}
          testId="cc-input"
          pasteImages={pasteImages}
          attachments={attachments}
        />
      ),
    },
    {
      id: 'hx',
      code: 'Hx',
      title: t`Hx — History`,
      done: visit.hx.trim() !== '',
      body: (
        <SectionText
          id="hx-input"
          label={t`History`}
          rows={4}
          value={visit.hx}
          placeholder={t`Present illness, onset, relevant background`}
          onChange={(hx) => patch({ hx })}
          readOnly={locked}
          testId="hx-input"
          pasteImages={pasteImages}
          attachments={attachments}
        />
      ),
    },
    {
      id: 'pe',
      code: 'PE',
      title: t`PE — Physical examination`,
      done: [visit.pe.weightKg, visit.pe.tempC, visit.pe.heartRate, visit.pe.respRate, visit.pe.notes].some((value) => value.trim() !== ''),
      body: (
        <>
          <Vitals pe={visit.pe} onChange={(pe) => patch({ pe })} readOnly={locked} />
          <SectionText
            id="pe-notes"
            label={t`Findings`}
            rows={3}
            value={visit.pe.notes}
            onChange={(notes) => patch({ pe: { ...visit.pe, notes } })}
            readOnly={locked}
            field
            pasteImages={pasteImages}
            attachments={attachments}
          />
        </>
      ),
    },
    {
      id: 'assessment',
      code: 'A',
      title: t`Assessment`,
      done: visit.assessment.diagnoses.length > 0 || visit.assessment.notes.trim() !== '',
      body: (
        <>
          <DiagnosisEditor visit={visit} onPatch={patch} readOnly={locked} />
          <SectionText
            id="assessment-notes"
            label={t`Clinical notes`}
            rows={3}
            value={visit.assessment.notes}
            onChange={(notes) => patch({ assessment: { ...visit.assessment, notes } })}
            readOnly={locked}
            field
            pasteImages={pasteImages}
            attachments={attachments}
          />
        </>
      ),
    },
    {
      id: 'tx',
      code: 'TX',
      title: t`TX — Treatment performed`,
      done: visit.tx.items.length > 0,
      body: <TxEditor visit={visit} onPatch={patch} readOnly={locked} />,
    },
    {
      id: 'rx',
      code: 'RX',
      title: t`RX — Prescription`,
      done: visit.rx.items.length > 0,
      body: <RxEditor visit={visit} onPatch={patch} readOnly={locked} />,
    },
    {
      id: 'plan',
      code: 'Plan',
      title: t`Plan`,
      done: visit.plan.text.trim() !== '' || Boolean(visit.plan.followUpDate),
      body: (
        <>
          <SectionText
            id="plan-text"
            label={t`Next steps, owner instructions`}
            rows={3}
            value={visit.plan.text}
            onChange={(text) => patch({ plan: { ...visit.plan, text } })}
            readOnly={locked}
            testId="plan-input"
            field
            pasteImages={pasteImages}
            attachments={attachments}
          />
          <FollowUpDate visit={visit} onPatch={patch} readOnly={locked} />
        </>
      ),
    },
    {
      id: 'photos',
      code: 'Files',
      title: t`Documents & photos`,
      done: false,
      body: <FilesPanel patient={patient} visits={[visit]} defaultVisitId={visit.id} inline />,
    },
  ]

  const linkedAppointment = visit.appointmentId ? data.appointments.find((appointment) => appointment.id === visit.appointmentId) : undefined

  return (
    <div className="encounter" data-testid="encounter" data-status={visit.status}>
      <div className="encounter-header" data-testid="encounter-header">
        <div className="encounter-identity">
          <button type="button" className="icon-button encounter-back" aria-label={t`Back to patient profile`} onClick={onBackToProfile}>
            <ArrowLeftIcon size={16} aria-hidden />
          </button>
          <span className="encounter-avatar" aria-hidden="true">
            {initials(patient.name)}
          </span>
          <div className="encounter-context">
            <div className="encounter-title-row">
              <h1 className="encounter-patient" data-testid="encounter-patient">{patient.name}</h1>
              <span className="mono">{patient.mrn}</span>
            </div>
            <span className="encounter-meta">
              {speciesLabel[patient.species]} · {patient.breed || '—'} · {patient.weightKg ? `${patient.weightKg} kg` : t`no weight`}
            </span>
            <span className="encounter-meta">
              {formatDate(visit.openedAt)}
              {linkedAppointment && (
                <>
                  {' · '}
                  <span className="encounter-appointment">
                    <CalendarIcon size={11} aria-hidden />
                    {formatClinicTime(linkedAppointment.startsAt)}
                    {linkedAppointment.vetName ? ` · ${linkedAppointment.vetName}` : ` · ${t`Unassigned`}`}
                  </span>
                </>
              )}
            </span>
          </div>
        </div>
        <div className="encounter-actions">
          <div className="segmented encounter-layout-switch" role="group" aria-label={t`Visit layout`}>
            <button type="button" aria-pressed={layout === 'split'} className={layout === 'split' ? 'active' : undefined} data-testid="layout-split" onClick={() => chooseLayout('split')}>
              <Trans>Split</Trans>
            </button>
            <button type="button" aria-pressed={layout === 'single'} className={layout === 'single' ? 'active' : undefined} data-testid="layout-single" onClick={() => chooseLayout('single')}>
              <Trans>One box</Trans>
            </button>
          </div>
          {!locked && (
            <Button variant="ghost" type="button" onClick={() => setDiscarding(true)}>
              <TrashBin2Icon size={15} aria-hidden /> <Trans>Discard</Trans>
            </Button>
          )}
          <Button type="button" data-testid="open-review" onClick={() => setReviewing(true)}>
            <ClipboardListIcon size={15} aria-hidden /> <Trans>Review</Trans>
          </Button>
          {locked ? (
            <Button type="button" data-testid="add-amendment" onClick={() => setAmending(true)}>
              <Trans>Add amendment</Trans>
            </Button>
          ) : (
            <Button type="button" data-testid="finalize-visit" onClick={requestFinalize}>
              <CheckCircleIcon size={15} aria-hidden /> <Trans>Finalize</Trans>
            </Button>
          )}
        </div>
      </div>

      {locked && (
        <div className="panel" role="status" data-testid="finalized-banner">
          <div className="flex flex-wrap items-center gap-2">
            <Pill tone="ok">
              <Trans>Finalized</Trans>
            </Pill>
            {visit.finalizedAt && (
              <span className="form-hint">
                <Trans>Finalized {formatTime(visit.finalizedAt)} · {formatDate(visit.finalizedAt)}</Trans>
              </span>
            )}
            <span className="form-hint">
              <Trans>This visit is locked and read-only. Corrections are recorded as append-only amendments.</Trans>
            </span>
          </div>
        </div>
      )}

      {(locked || amendments.length > 0) && (
        <section className="panel" data-testid="amendments-section">
          <header className="encounter-section-head">
            <h2>
              <Trans>Amendments</Trans>
            </h2>
          </header>
          {amendments.length === 0 ? (
            <p className="form-hint">
              <Trans>No amendments recorded.</Trans>
            </p>
          ) : (
            <ul className="item-list" data-testid="amendment-list">
              {amendments.map((amendment) => (
                <li key={amendment.id}>
                  <div className="cell-stack">
                    <strong>{amendment.reason}</strong>
                    <span>{amendment.content}</span>
                    <span className="form-hint">{formatTime(amendment.createdAt)}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {layout === 'split' && (
        <nav className="section-nav" aria-label={t`Visit sections`}>
          {sections.map((section) => (
            <a key={section.id} href={`#section-${section.id}`} className={section.done ? 'is-done' : undefined} title={section.title}>
              {section.code}
              {section.done && (
                <span className="section-nav-done" aria-hidden="true">
                  ✓
                </span>
              )}
            </a>
          ))}
        </nav>
      )}

      {layout === 'split' ? (
        <div className="encounter-stack">
          {sections.map((section) => (
            <Section key={section.id} id={section.id} code={section.code} title={section.title} done={section.done}>
              {section.body}
            </Section>
          ))}
        </div>
      ) : (
        <div className="panel encounter-document" data-testid="encounter-document">
          <DocSection id="note" title={t`Visit note`}>
            <SingleText key={visit.id} visit={visit} onPatch={patch} readOnly={locked} pasteImages={pasteImages} attachments={attachments} />
          </DocSection>
          <DocSection id="photos" title={t`Documents & photos`}>
            <FilesPanel patient={patient} visits={[visit]} defaultVisitId={visit.id} inline />
          </DocSection>
        </div>
      )}

      {reviewing && (
        <ReviewDialog
          visit={visit}
          patient={patient}
          onClose={() => setReviewing(false)}
          onCloseVisit={() => {
            setReviewing(false)
            onCloseVisit()
          }}
        />
      )}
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
                // Only a successful discard may delete the attachments'
                // bytes — what the dialog promises ("removed from this
                // computer", BUG-16). The verdict comes from running the
                // same reducer the dispatch runs.
                const linkedAttachments = data.attachments.filter((attachment) => attachment.visitId === visit.id)
                const simulated = reducer({ data, session }, { type: 'visitDiscard', visitId: visit.id })
                dispatch({ type: 'visitDiscard', visitId: visit.id })
                const rejection = simulated.session.lastRejection
                if (rejection && rejection !== session.lastRejection) {
                  setDiscarding(false)
                } else {
                  void Promise.all(linkedAttachments.map((attachment) => deletePhoto(attachment)))
                  onCloseVisit()
                }
              }}
            >
              <TrashBin2Icon size={15} aria-hidden /> <Trans>Discard visit</Trans>
            </Button>
          </div>
        </Modal>
      )}
      {finalizing && (
        <Modal
          label={t`Finalize visit`}
          title={<Trans>Finalize visit</Trans>}
          subtitle={`${patient.name} · ${formatDate(visit.openedAt)}`}
          onClose={finalizeBusy ? () => {} : () => setFinalizing(false)}
        >
          <p className="form-hint">
            <Trans>
              Finalizing locks this visit. The record becomes read-only, and any later correction must be recorded as an append-only amendment.
            </Trans>
          </p>
          {finalizeError && (
            <p className="form-hint is-bad" role="alert" data-testid="finalize-error">
              {finalizeError}
            </p>
          )}
          <div className="panel-footer">
            <Button variant="outline" type="button" onClick={() => setFinalizing(false)} disabled={finalizeBusy}>
              <Trans>Keep editing</Trans>
            </Button>
            <Button type="button" onClick={confirmFinalize} disabled={finalizeBusy} data-testid="confirm-finalize-visit">
              <Trans>Finalize visit</Trans>
            </Button>
          </div>
        </Modal>
      )}
      {amending && <AmendmentDialog visitId={visit.id} onClose={() => setAmending(false)} />}
    </div>
  )
}

/** Append-only correction recorded against a finalized visit. */
const AmendmentDialog = ({ visitId, onClose }: { visitId: string; onClose: () => void }) => {
  const { t } = useLingui()
  const lifecycle = useVisitLifecycle()
  const [reason, setReason] = useState('')
  const [content, setContent] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = () => {
    if (busy) return
    if (!reason.trim() || !content.trim()) {
      setError(t`An amendment needs both a reason and the correction.`)
      return
    }
    setBusy(true)
    setError(null)
    void lifecycle.amend(visitId, { reason, content }).then((result) => {
      setBusy(false)
      if (result.ok) onClose()
      else setError(result.message ?? t`The amendment could not be recorded.`)
    })
  }

  return (
    <Modal label={t`Add amendment`} title={<Trans>Add amendment</Trans>} onClose={busy ? () => {} : onClose}>
      <p className="form-hint">
        <Trans>The finalized visit is never edited. The amendment is appended to its record with the reason and the correction.</Trans>
      </p>
      <Field label={t`Reason for amendment`} htmlFor="amendment-reason">
        <textarea
          id="amendment-reason"
          name="amendment-reason"
          className="input"
          rows={2}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          data-testid="amendment-reason"
        />
      </Field>
      <Field label={t`Correction`} htmlFor="amendment-content">
        <textarea
          id="amendment-content"
          name="amendment-content"
          className="input"
          rows={4}
          value={content}
          onChange={(event) => setContent(event.target.value)}
          data-testid="amendment-content"
        />
      </Field>
      {error && (
        <p className="form-hint is-bad" role="alert" data-testid="amendment-error">
          {error}
        </p>
      )}
      <div className="panel-footer">
        <Button variant="outline" type="button" onClick={onClose} disabled={busy}>
          <Trans>Cancel</Trans>
        </Button>
        <Button type="button" onClick={submit} disabled={busy} data-testid="save-amendment">
          <Trans>Save amendment</Trans>
        </Button>
      </div>
    </Modal>
  )
}

/** One encounter section as a boxed panel with its code badge and started state. */
const Section = ({ id, code, title, done = false, children }: { id: string; code?: string; title: string; done?: boolean; children: ReactNode }) => {
  const { t } = useLingui()
  return (
    <section id={`section-${id}`} className="panel encounter-section" data-done={done ? '' : undefined}>
      <header className="encounter-section-head">
        {code && (
          <span className="encounter-section-code" aria-hidden="true">
            {code}
          </span>
        )}
        <h2>{title}</h2>
        {done && (
          <span className="encounter-section-state" aria-label={t`Section started`}>
            <CheckCircleIcon size={14} aria-hidden />
          </span>
        )}
      </header>
      {children}
    </section>
  )
}

/** One encounter section inside the continuous document layout. */
const DocSection = ({ id, title, done = false, children }: { id: string; title: string; done?: boolean; children: ReactNode }) => {
  const { t } = useLingui()
  return (
    <section id={`section-${id}`} className="doc-section" data-done={done ? '' : undefined}>
      <header className="doc-section-head">
        <h2>{title}</h2>
        {done && (
          <span className="encounter-section-state" aria-label={t`Section started`}>
            <CheckCircleIcon size={14} aria-hidden />
          </span>
        )}
      </header>
      {children}
    </section>
  )
}

/**
 * One box: the whole encounter as a document. The draft is local while typing
 * so parsing can never fight the cursor; it re-initialises from the visit when
 * the editor is mounted again (the caller keys it by visit). Write shows the
 * plain-text source; Preview renders the same text with pasted photos inline
 * (the md reader pattern). Finalized visits always open in Preview.
 */
const SingleText = ({
  visit,
  onPatch,
  readOnly = false,
  pasteImages,
  attachments,
}: {
  visit: Visit
  onPatch: (part: Partial<Visit>) => void
  readOnly?: boolean
  pasteImages?: PasteImages
  attachments: Attachment[]
}) => {
  const { t } = useLingui()
  const [draft, setDraft] = useState(() => serializeEncounterText(visit))
  const [mode, setMode] = useState<'write' | 'preview'>('write')
  const [pasting, setPasting] = useState(false)
  const [pasteError, setPasteError] = useState<string | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const draftRef = useRef(draft)
  const preview = readOnly || mode === 'preview'

  const updateDraft = (next: string) => {
    draftRef.current = next
    setDraft(next)
  }

  const handlePaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    if (readOnly || !pasteImages) return
    const files = clipboardImageFiles(event.clipboardData)
    if (files.length === 0) return
    event.preventDefault()
    const textarea = event.currentTarget
    const start = textarea.selectionStart ?? textarea.value.length
    const end = textarea.selectionEnd ?? start
    setPasting(true)
    setPasteError(null)
    void pasteImages(files, t`Pasted image`).then((result) => {
      setPasting(false)
      if (result.error || result.tokens.length === 0) {
        setPasteError(result.error ?? t`Could not attach the pasted image - try again.`)
        return
      }
      const inserted = insertEncounterImage(draftRef.current, start, end, result.tokens.join('\n'))
      updateDraft(inserted.text)
      onPatch(applyEncounterText(visit, inserted.text))
      requestAnimationFrame(() => {
        const element = textareaRef.current
        if (!element) return
        element.focus()
        element.setSelectionRange(inserted.caret, inserted.caret)
      })
    })
  }

  return (
    <div className="single-editor" data-testid="single-editor">
      {!readOnly && (
        <div className="single-editor-bar">
          <div className="seg" role="group" aria-label={t`Note view`}>
            <button
              type="button"
              aria-pressed={mode === 'write'}
              className={mode === 'write' ? 'active' : undefined}
              data-testid="note-write"
              onClick={() => setMode('write')}
            >
              <Trans>Write</Trans>
            </button>
            <button
              type="button"
              aria-pressed={mode === 'preview'}
              className={mode === 'preview' ? 'active' : undefined}
              data-testid="note-preview"
              onClick={() => setMode('preview')}
            >
              <Trans>Preview</Trans>
            </button>
          </div>
          {pasteImages && (
            <span className="form-hint">
              <Trans>Paste an image to embed it inline in the note.</Trans>
            </span>
          )}
        </div>
      )}
      {preview ? (
        <div className="single-preview" data-testid="note-preview-view">
          <InlineNoteContent text={draft} attachments={attachments} />
        </div>
      ) : (
        <>
          <textarea
            ref={textareaRef}
            id="single-input"
            name="single-input"
            className="single-textarea"
            rows={18}
            spellCheck={false}
            autoComplete="off"
            aria-label={t`Whole encounter`}
            value={draft}
            readOnly={readOnly}
            data-testid="single-input"
            onPaste={handlePaste}
            onChange={(event) => {
              if (readOnly) return
              updateDraft(event.target.value)
              onPatch(applyEncounterText(visit, event.target.value))
            }}
          />
          {pasting && (
            <span className="note-paste-status" role="status">
              <LoaderIcon size={12} className="animate-spin" aria-hidden /> <Trans>Attaching image.</Trans>
            </span>
          )}
          {pasteError && (
            <span className="note-paste-status is-bad" role="alert">
              {pasteError}
            </span>
          )}
          {hasNoteImages(draft) && (
            <div className="note-inline-block">
              <InlineNoteContent text={draft} attachments={attachments} variant="inline" imagesOnly />
            </div>
          )}
        </>
      )}
      <p className="form-hint">
        <Trans>
          One line per entry. Section headers (CC:, Hx:, PE vitals:, TX:, RX: …) keep the structured record in step with the text.
        </Trans>
      </p>
    </div>
  )
}

interface SectionTextProps {
  id: string
  label: string
  rows: number
  value: string
  placeholder?: string
  onChange: (value: string) => void
  testId?: string
  /** Show the visible field label above the control. */
  field?: boolean
  readOnly?: boolean
  /** Paste pipeline for inline images; omitted on fields that are not notes. */
  pasteImages?: PasteImages
  attachments?: Attachment[]
}

const SectionText = ({
  id,
  label,
  rows,
  value,
  placeholder,
  onChange,
  testId,
  field = false,
  readOnly = false,
  pasteImages,
  attachments = NO_ATTACHMENTS,
}: SectionTextProps) => {
  const { t } = useLingui()
  const [pasting, setPasting] = useState(false)
  const [pasteError, setPasteError] = useState<string | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const images = hasNoteImages(value) ? noteImageIds(value) : []

  const handlePaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    if (readOnly || !pasteImages) return
    const files = clipboardImageFiles(event.clipboardData)
    if (files.length === 0) return
    event.preventDefault()
    const textarea = event.currentTarget
    const start = textarea.selectionStart ?? textarea.value.length
    const end = textarea.selectionEnd ?? start
    setPasting(true)
    setPasteError(null)
    void pasteImages(files, t`Pasted image`).then((result) => {
      setPasting(false)
      if (result.error || result.tokens.length === 0) {
        setPasteError(result.error ?? t`Could not attach the pasted image - try again.`)
        return
      }
      const latest = textareaRef.current?.value ?? value
      const inserted = insertTextAt(latest, start, end, result.tokens.join('\n'))
      onChange(inserted.value)
      requestAnimationFrame(() => {
        const element = textareaRef.current
        if (!element) return
        element.focus()
        element.setSelectionRange(inserted.caret, inserted.caret)
      })
    })
  }

  const control =
    readOnly && images.length > 0 ? (
      <div className="input note-readonly-content" id={id} data-testid={testId}>
        <InlineNoteContent text={value} attachments={attachments} variant="inline" />
      </div>
    ) : (
      <>
        <textarea
          ref={textareaRef}
          id={id}
          name={id}
          className="input"
          rows={rows}
          value={value}
          aria-label={label}
          placeholder={placeholder}
          autoComplete="off"
          readOnly={readOnly}
          data-testid={testId}
          onPaste={handlePaste}
          onChange={(event) => onChange(event.target.value)}
        />
        {pasting && (
          <span className="note-paste-status" role="status">
            <LoaderIcon size={12} className="animate-spin" aria-hidden /> <Trans>Attaching image.</Trans>
          </span>
        )}
        {pasteError && (
          <span className="note-paste-status is-bad" role="alert">
            {pasteError}
          </span>
        )}
        {images.length > 0 && (
          <div className="note-inline-block">
            <InlineNoteContent text={value} attachments={attachments} variant="inline" imagesOnly />
          </div>
        )}
      </>
    )
  if (!field) return control
  return (
    <Field label={label} htmlFor={id}>
      {control}
    </Field>
  )
}

/** The four PE measurements as a labelled grid. */
const Vitals = ({ pe, onChange, readOnly = false }: { pe: Visit['pe']; onChange: (pe: Visit['pe']) => void; readOnly?: boolean }) => {
  const { t } = useLingui()
  const fields = [
    { key: 'weightKg', label: t`Weight (kg)`, id: 'pe-weight' },
    { key: 'tempC', label: t`Temp (°C)`, id: 'pe-temp' },
    { key: 'heartRate', label: t`Heart rate`, id: 'pe-hr' },
    { key: 'respRate', label: t`Resp rate`, id: 'pe-rr' },
  ] satisfies { key: keyof Visit['pe']; label: string; id: string }[]
  const set = (key: keyof Visit['pe'], value: string) => onChange({ ...pe, [key]: value })
  return (
    <div className="vitals-grid">
      {fields.map(({ key, label, id }) => (
        <Field label={label} htmlFor={id} key={key}>
          <Input id={id} inputMode="decimal" value={pe[key]} disabled={readOnly} onChange={(event) => set(key, event.target.value)} />
        </Field>
      ))}
    </div>
  )
}

const FollowUpDate = ({ visit, onPatch, readOnly = false }: { visit: Visit; onPatch: (part: Partial<Visit>) => void; readOnly?: boolean }) => {
  const { t } = useLingui()
  const setDate = (followUpDate: string) => onPatch({ plan: { ...visit.plan, followUpDate: followUpDate || undefined } })
  return (
    <Field label={t`Follow-up date (optional)`} htmlFor="plan-followup">
      <DatePicker
        id="plan-followup"
        label={t`Follow-up date (optional)`}
        value={visit.plan.followUpDate ?? ''}
        onChange={setDate}
        disabled={readOnly}
        onClear={readOnly ? undefined : () => setDate('')}
      />
    </Field>
  )
}

/** The "type a line, press Add" row shared by the diagnosis, treatment and RX editors. */
const AddRow = ({
  value,
  onChange,
  onAdd,
  placeholder,
  ariaLabel,
  label,
  testId,
}: {
  value: string
  onChange: (value: string) => void
  onAdd: () => void
  placeholder: string
  ariaLabel: string
  label: ReactNode
  testId?: string
}) => (
  <div className="add-row">
    <input
      className="input"
      value={value}
      aria-label={ariaLabel}
      placeholder={placeholder}
      autoComplete="off"
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={(event) => event.key === 'Enter' && onAdd()}
    />
    <button type="button" className="button secondary" data-testid={testId} onClick={onAdd}>
      {label}
    </button>
  </div>
)

const DiagnosisEditor = ({ visit, onPatch, readOnly = false }: { visit: Visit; onPatch: (part: Partial<Visit>) => void; readOnly?: boolean }) => {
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
        <ul className="diagnosis-list">
          {diagnoses.map((diagnosis) => (
            <li key={diagnosis.id}>
              <Select
                className="diagnosis-status"
                aria-label={t`Diagnosis status`}
                disabled={readOnly}
                value={diagnosis.status}
                onValueChange={(status) =>
                  onPatch({
                    assessment: {
                      ...visit.assessment,
                      diagnoses: diagnoses.map((d) => (d.id === diagnosis.id ? { ...d, status } : d)),
                    },
                  })
                }
                options={
                  [
                    { value: 'provisional', label: t`provisional` },
                    { value: 'confirmed', label: t`confirmed` },
                  ] satisfies SelectOption<Diagnosis['status']>[]
                }
              />
              <span>{diagnosis.description}</span>
              {!readOnly && (
                <button
                  type="button"
                  className="icon-button"
                  aria-label={t`Remove diagnosis`}
                  onClick={() => onPatch({ assessment: { ...visit.assessment, diagnoses: diagnoses.filter((d) => d.id !== diagnosis.id) } })}
                >
                  ×
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {!readOnly && (
        <AddRow
          value={description}
          onChange={setDescription}
          onAdd={add}
          ariaLabel={t`New diagnosis`}
          placeholder={t`e.g. Parasitic otitis externa`}
          label={<Trans>Add diagnosis</Trans>}
        />
      )}
    </>
  )
}

const TxEditor = ({ visit, onPatch, readOnly = false }: { visit: Visit; onPatch: (part: Partial<Visit>) => void; readOnly?: boolean }) => {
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
        <ul className="item-list">
          {items.map((item) => (
            <li key={item.id}>
              <span>{item.description}</span>
              {!readOnly && (
                <button type="button" className="icon-button" aria-label={t`Remove`} onClick={() => onPatch({ tx: { items: items.filter((i) => i.id !== item.id) } })}>
                  <TrashBin2Icon size={14} aria-hidden />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {!readOnly && (
        <AddRow
          value={value}
          onChange={setValue}
          onAdd={add}
          ariaLabel={t`Treatment given at the clinic`}
          placeholder={t`e.g. IV fluids 100 ml, wound dressing`}
          label={<Trans>Add</Trans>}
        />
      )}
    </>
  )
}

type RxRow = Visit['rx']['items'][number]
type RxKey = keyof RxRow

const RxEditor = ({ visit, onPatch, readOnly = false }: { visit: Visit; onPatch: (part: Partial<Visit>) => void; readOnly?: boolean }) => {
  const { t } = useLingui()
  const rows = visit.rx.items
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

  return (
    <>
      {rows.length === 0 && (
        <p className="form-hint">
          <Trans>No medication prescribed yet.</Trans>
        </p>
      )}
      {rows.length > 0 && (
        <div className="rx-table" data-testid="rx-table">
          <div className="table-head">
            {columns.map((column) => (
              <span key={column.key}>{text(column)}</span>
            ))}
            <span aria-hidden />
          </div>
          {rows.map((row) => (
            <div key={row.id} className="table-row rx-row">
              {columns.map((column) => (
                <Input
                  key={column.key}
                  name={column.key}
                  aria-label={column.label}
                  autoComplete="off"
                  disabled={readOnly}
                  value={row[column.key] ?? ''}
                  onChange={(event) => patchRow(row.id, column.key, event.target.value)}
                />
              ))}
              {!readOnly && (
                <button type="button" className="icon-button" aria-label={t`Remove medication`} onClick={() => remove(row.id)}>
                  <TrashBin2Icon size={14} aria-hidden />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      {!readOnly && (
        <button type="button" className="button secondary" data-testid="add-rx" onClick={add}>
          <Trans>Add medication</Trans>
        </button>
      )}
    </>
  )
}
