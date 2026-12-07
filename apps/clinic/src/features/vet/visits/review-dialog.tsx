import { useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { CheckCircle2 } from 'lucide-react'
import { Modal } from '@/components/patterns/modal'
import { useClinic } from '@/lib/vet/store'
import { formatDate } from '@/lib/vet/format'
import type { Patient, Visit } from '@/lib/vet/types'

interface ReviewDialogProps {
  visit: Visit
  patient: Patient
  onClose: () => void
  /** Called after a successful finalize so the view can fall back. */
  onFinalized: () => void
}

/**
 * Review and finalize (design-plan §6.5): a readable summary of every
 * section before the deliberate act of finalizing. Drafts are already
 * saved continuously — finalization is what makes the record read-only,
 * so it gets its own confirmation step here, not a hidden side effect.
 */
export const ReviewDialog = ({ visit, patient, onClose, onFinalized }: ReviewDialogProps) => {
  const { data, dispatch } = useClinic()
  const { t } = useLingui()
  const [confirming, setConfirming] = useState(false)
  const photos = data.attachments.filter((attachment) => attachment.patientId === patient.id).length

  const finalize = () => {
    dispatch({ type: 'visitFinalize', visitId: visit.id })
    onClose()
    onFinalized()
  }

  return (
    <Modal
      label={t`Review encounter`}
      title={<Trans>Review encounter</Trans>}
      subtitle={`${patient.name} · ${formatDate(visit.openedAt)}`}
      onClose={onClose}
      wide
    >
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
      {!confirming ? (
        <div className="panel-footer">
          <button type="button" className="button secondary" onClick={onClose} data-testid="review-back">
            <Trans>Return to edit</Trans>
          </button>
          <button type="button" className="button primary" onClick={() => setConfirming(true)}>
            <Trans>Finalize visit…</Trans>
          </button>
        </div>
      ) : (
        <>
          <p className="form-hint is-bad" role="alert">
            <Trans>
              Finalizing makes this record read-only on this computer. It cannot be edited or discarded afterwards — corrections
              would go into a new visit.
            </Trans>
          </p>
          <div className="panel-footer">
            <button type="button" className="button secondary" onClick={() => setConfirming(false)}>
              <Trans>No, keep it as a draft</Trans>
            </button>
            <button type="button" className="button primary" data-testid="confirm-finalize" onClick={finalize}>
              <CheckCircle2 size={15} /> <Trans>Finalize now</Trans>
            </button>
          </div>
        </>
      )}
    </Modal>
  )
}

const SummaryRow = ({ label, value, plainCount }: { label: string; value: string; plainCount?: boolean }) => (
  <div className="review-row">
    <strong>{label}</strong>
    <span className={plainCount ? 'mono' : undefined}>{value || '—'}</span>
  </div>
)
