import { Trans, useLingui } from '@lingui/react/macro'
import { Modal } from '@/shared/ui/patterns/modal'
import { Pill } from '@/shared/ui/patterns/fields'
import { useClinic } from '@/app/store/store'
import { formatDate, formatTime } from '@/shared/lib/format'
import { hasNoteImages } from '@/shared/lib/note-images'
import { InlineNoteContent } from '@/shared/ui/patterns/note-content'
import type { Attachment, Patient, Visit } from '@/shared/domain/types'
import { Button } from '@/shared/ui/button'

const NO_ATTACHMENTS: Attachment[] = []

interface ReviewDialogProps {
  visit: Visit
  patient: Patient
  onClose: () => void
  /** Leaves the encounter for the visits list; the primary Close action. */
  onCloseVisit?: () => void
}

/**
 * Review (design-plan §6.5): a readable summary of every section. The
 * encounter stays editable — this is a reading aid, not a gate; the record
 * is saved continuously either way.
 */
export const ReviewDialog = ({ visit, patient, onClose, onCloseVisit }: ReviewDialogProps) => {
  const { data } = useClinic()
  const { t } = useLingui()
  const photos = data.attachments.filter((attachment) => attachment.patientId === patient.id).length
  const locked = visit.status === 'finalized'
  const amendments = visit.amendments ?? []

  return (
    <Modal label={t`Review visit`} title={<Trans>Review visit</Trans>} subtitle={`${patient.name} · ${formatDate(visit.openedAt)}`} onClose={onClose} wide>
      <div className="flex flex-wrap items-center gap-2">
        {locked ? (
          <Pill tone="ok">
            <Trans>Finalized</Trans>
          </Pill>
        ) : (
          <Pill tone="muted">
            <Trans>Draft</Trans>
          </Pill>
        )}
        {locked && visit.finalizedAt && (
          <span className="form-hint">
            {formatDate(visit.finalizedAt)} · {formatTime(visit.finalizedAt)}
          </span>
        )}
      </div>
      <div className="review-summary" data-testid="review-summary">
        <SummaryRow label={t`CC — Chief complaint`} value={visit.cc} attachments={data.attachments} />
        <SummaryRow label={t`Hx — History`} value={visit.hx} attachments={data.attachments} />
        <SummaryRow
          label={t`PE - Physical examination`}
          attachments={data.attachments}
          value={[
            visit.pe.weightKg && `${t`weight`} ${visit.pe.weightKg} kg`,
            visit.pe.tempC && `${visit.pe.tempC} °C`,
            visit.pe.heartRate && `HR ${visit.pe.heartRate}`,
            visit.pe.respRate && `RR ${visit.pe.respRate}`,
            visit.pe.notes,
          ]
            .filter(Boolean)
            .join(' · ')}
        />
        <SummaryRow
          label={t`Assessment`}
          attachments={data.attachments}
          value={[visit.assessment.diagnoses.map((d) => d.description).join(', '), visit.assessment.notes].filter(Boolean).join(' - ')}
        />
        <SummaryRow label={t`TX — Treatment`} value={visit.tx.items.map((item) => item.description).join('; ')} attachments={data.attachments} />
        <SummaryRow
          label={t`RX — Prescription`}
          attachments={data.attachments}
          value={visit.rx.items.map((row) => [row.medication, row.dose, row.route, row.frequency, row.duration].filter(Boolean).join(' ')).join('; ')}
        />
        <SummaryRow
          label={t`Plan`}
          attachments={data.attachments}
          value={[visit.plan.text, visit.plan.followUpDate ? `${t`follow-up`} ${formatDate(visit.plan.followUpDate)}` : ''].filter(Boolean).join(' - ')}
        />
        <SummaryRow label={t`Photos & documents`} value={`${photos}`} plainCount />
        {amendments.length > 0 && (
          <div className="review-row" data-testid="review-amendments">
            <strong>
              <Trans>Amendments</Trans>
            </strong>
            <ul className="flex flex-col gap-1">
              {amendments.map((amendment) => (
                <li key={amendment.id}>
                  <span className="font-medium">{amendment.reason}</span> — {amendment.content}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <div className="panel-footer">
        <Button variant="outline" type="button" onClick={onClose} data-testid="review-back">
          {locked ? <Trans>Return to visit</Trans> : <Trans>Return to edit</Trans>}
        </Button>
        <Button type="button" onClick={onCloseVisit ?? onClose} data-testid="review-close">
          <Trans>Close</Trans>
        </Button>
      </div>
    </Modal>
  )
}

const SummaryRow = ({
  label,
  value,
  attachments = NO_ATTACHMENTS,
  plainCount,
}: {
  label: string
  value: string
  attachments?: Attachment[]
  plainCount?: boolean
}) => (
  <div className="review-row">
    <strong>{label}</strong>
    <div className={plainCount ? 'review-value mono' : 'review-value'}>
      {value && !plainCount && hasNoteImages(value) ? (
        <InlineNoteContent text={value} attachments={attachments} variant="inline" />
      ) : (
        value || '-'
      )}
    </div>
  </div>
)
