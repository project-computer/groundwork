import { Trans, useLingui } from '@lingui/react/macro'
import { Modal } from '@/shared/ui/patterns/modal'
import { useClinic } from '@/app/store/store'
import { formatDate } from '@/shared/lib/format'
import type { Patient, Visit } from '@/shared/domain/types'
import { Button } from '@/shared/ui/button'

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

  return (
    <Modal label={t`Review visit`} title={<Trans>Review visit</Trans>} subtitle={`${patient.name} · ${formatDate(visit.openedAt)}`} onClose={onClose} wide>
      <div className="review-summary" data-testid="review-summary">
        <SummaryRow label={t`CC — Chief complaint`} value={visit.cc} />
        <SummaryRow label={t`Hx — History`} value={visit.hx} />
        <SummaryRow
          label={t`PE — Physical examination`}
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
          value={[visit.assessment.diagnoses.map((d) => d.description).join(', '), visit.assessment.notes].filter(Boolean).join(' — ')}
        />
        <SummaryRow label={t`TX — Treatment`} value={visit.tx.items.map((item) => item.description).join('; ')} />
        <SummaryRow
          label={t`RX — Prescription`}
          value={visit.rx.items.map((row) => [row.medication, row.dose, row.route, row.frequency, row.duration].filter(Boolean).join(' ')).join('; ')}
        />
        <SummaryRow
          label={t`Plan`}
          value={[visit.plan.text, visit.plan.followUpDate ? `${t`follow-up`} ${formatDate(visit.plan.followUpDate)}` : ''].filter(Boolean).join(' — ')}
        />
        <SummaryRow label={t`Photos & documents`} value={`${photos}`} plainCount />
      </div>
      <div className="panel-footer">
        <Button variant="outline" type="button" onClick={onClose} data-testid="review-back">
          <Trans>Return to edit</Trans>
        </Button>
        <Button type="button" onClick={onCloseVisit ?? onClose} data-testid="review-close">
          <Trans>Close</Trans>
        </Button>
      </div>
    </Modal>
  )
}

const SummaryRow = ({ label, value, plainCount }: { label: string; value: string; plainCount?: boolean }) => (
  <div className="review-row">
    <strong>{label}</strong>
    <span className={plainCount ? 'mono' : undefined}>{value || '—'}</span>
  </div>
)
