import { useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { CloseIcon } from '@solar-icons/react/linear/close'
import { NativeSelect } from '@/shared/ui/patterns/fields'
import { Button } from '@/shared/ui/button'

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
      <NativeSelect value={patientId} onChange={(e) => setPatientId(e.target.value)} aria-label={t`Walk-in patient`}>
        {patients.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </NativeSelect>
      <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t`e.g. Nail trim…`} aria-label={t`Walk-in reason`} />
      <Button disabled={!patientId} onClick={() => { onSubmit(patientId, reason); onCancel() }}>
        <Trans>Add</Trans>
      </Button>
      <button className="icon-button" onClick={onCancel} aria-label={t`Cancel walk-in`}>
        <CloseIcon size={15} />
      </button>
    </div>
  )
}
