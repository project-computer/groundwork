import { useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { CloseIcon } from '@solar-icons/react/linear/close'
import { Button } from '@/shared/ui/button'
import { Input } from '@/shared/ui/input'
import { Select } from '@/shared/ui/select'

/** Inline walk-in form under the waiting queue (moved verbatim from index). */
export const WalkInForm = ({
  patients,
  onSubmit,
  onCancel,
}: {
  patients: { id: string; name: string }[]
  onSubmit: (patientId: string, reason: string) => void
  onCancel: () => void
}) => {
  const { t } = useLingui()
  const [patientId, setPatientId] = useState(patients[0]?.id ?? '')
  const [reason, setReason] = useState('')
  return (
    <div className="walkin-form">
      <Select
        className="min-w-[120px] flex-1"
        name="walk-in-patient"
        value={patientId}
        onValueChange={setPatientId}
        aria-label={t`Walk-in patient`}
        options={patients.map((p) => ({ value: p.id, label: p.name }))}
      />
      <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t`e.g. Nail trim…`} aria-label={t`Walk-in reason`} name="walk-in-reason" autoComplete="off" />
      <Button disabled={!patientId} onClick={() => { onSubmit(patientId, reason); onCancel() }}>
        <Trans>Add</Trans>
      </Button>
      <button type="button" className="icon-button" onClick={onCancel} aria-label={t`Cancel walk-in`}>
        <CloseIcon size={15} aria-hidden />
      </button>
    </div>
  )
}
