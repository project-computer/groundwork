import { useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { AddIcon } from '@solar-icons/react/linear/add'
import { CloseCircleIcon } from '@solar-icons/react/linear/close-circle'
import { usePharmacy } from '@/app/store/pharmacy-store'
import { Button } from '@/shared/ui/button'
import { Input } from '@/shared/ui/input'
import { Field } from '@/shared/ui/patterns/fields'
import { Modal } from '@/shared/ui/patterns/modal'

interface PrescriptionDialogProps {
  onClose: () => void
}

interface LineDraft {
  key: string
  medication: string
  dose: string
  route: string
  frequency: string
  duration: string
  quantity: string
  instructions: string
}

const emptyLine = (): LineDraft => ({ key: crypto.randomUUID(), medication: '', dose: '', route: '', frequency: '', duration: '', quantity: '', instructions: '' })

const optional = (value: string): string | undefined => value.trim() || undefined

/**
 * Records the prescription a customer presents. It is the pharmacy's own
 * record of what was written, not a clinic Visit, so the store stays
 * standalone.
 */
export const PrescriptionDialog = ({ onClose }: PrescriptionDialogProps) => {
  const { dispatch } = usePharmacy()
  const { t } = useLingui()
  const [patientName, setPatientName] = useState('')
  const [species, setSpecies] = useState('')
  const [customerName, setCustomerName] = useState('')
  const [prescriberName, setPrescriberName] = useState('')
  const [prescriptionNumber, setPrescriptionNumber] = useState('')
  const [issuedAt, setIssuedAt] = useState('')
  const [lines, setLines] = useState<LineDraft[]>([emptyLine()])
  const [error, setError] = useState<string | null>(null)

  const setLine = (key: string, patch: Partial<LineDraft>) =>
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...patch } : line)))

  const submit = () => {
    if (!patientName.trim()) {
      setError(t`Enter the patient name on the prescription.`)
      document.getElementById('rx-patient')?.focus()
      return
    }
    const filled = lines.filter((line) => line.medication.trim())
    if (filled.length === 0) {
      setError(t`Add at least one medication.`)
      return
    }
    dispatch({
      type: 'prescriptionCreate',
      prescription: {
        patientName,
        species: optional(species),
        customerName: optional(customerName),
        prescriberName: optional(prescriberName),
        prescriptionNumber: optional(prescriptionNumber),
        issuedAt: issuedAt || undefined,
        lines: filled.map((line) => ({
          medication: line.medication,
          dose: optional(line.dose),
          route: optional(line.route),
          frequency: optional(line.frequency),
          duration: optional(line.duration),
          quantity: optional(line.quantity),
          instructions: optional(line.instructions),
        })),
      },
    })
    onClose()
  }

  return (
    <Modal title={<Trans>New prescription</Trans>} subtitle={<Trans>What the prescriber wrote, before anything is supplied.</Trans>} onClose={onClose} wide>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        <div className="form-grid">
          <Field label={t`Patient name`} htmlFor="rx-patient">
            <Input id="rx-patient" name="rx-patient" autoComplete="off" value={patientName} onChange={(event) => setPatientName(event.target.value)} />
          </Field>
          <Field label={t`Species`} htmlFor="rx-species">
            <Input id="rx-species" name="rx-species" autoComplete="off" placeholder={t`e.g. dog, cat`} value={species} onChange={(event) => setSpecies(event.target.value)} />
          </Field>
          <Field label={t`Customer name (optional)`} htmlFor="rx-customer">
            <Input id="rx-customer" name="rx-customer" autoComplete="name" value={customerName} onChange={(event) => setCustomerName(event.target.value)} />
          </Field>
          <Field label={t`Prescriber (optional)`} htmlFor="rx-prescriber">
            <Input id="rx-prescriber" name="rx-prescriber" autoComplete="off" value={prescriberName} onChange={(event) => setPrescriberName(event.target.value)} />
          </Field>
          <Field label={t`Prescription number (optional)`} htmlFor="rx-number">
            <Input id="rx-number" name="rx-number" autoComplete="off" spellCheck={false} value={prescriptionNumber} onChange={(event) => setPrescriptionNumber(event.target.value)} />
          </Field>
          <Field label={t`Issued on (optional)`} htmlFor="rx-issued">
            <Input id="rx-issued" name="rx-issued" type="date" value={issuedAt} onChange={(event) => setIssuedAt(event.target.value)} />
          </Field>
        </div>

        <h3 className="form-section-title">
          <Trans>Medications</Trans>
        </h3>
        <div className="flex flex-col gap-3">
          {lines.map((line, index) => (
            <fieldset key={line.key} className="rounded-lg border p-3">
              <legend className="px-1 text-xs font-medium text-muted-foreground">
                <Trans>Line {index + 1}</Trans>
              </legend>
              <div className="form-grid">
                <Field label={t`Medication`} htmlFor={`rx-medication-${line.key}`}>
                  <Input id={`rx-medication-${line.key}`} name={`rx-medication-${line.key}`} autoComplete="off" value={line.medication} onChange={(event) => setLine(line.key, { medication: event.target.value })} />
                </Field>
                <Field label={t`Dose`} htmlFor={`rx-dose-${line.key}`}>
                  <Input id={`rx-dose-${line.key}`} name={`rx-dose-${line.key}`} autoComplete="off" placeholder={t`e.g. 1 tablet`} value={line.dose} onChange={(event) => setLine(line.key, { dose: event.target.value })} />
                </Field>
                <Field label={t`Route`} htmlFor={`rx-route-${line.key}`}>
                  <Input id={`rx-route-${line.key}`} name={`rx-route-${line.key}`} autoComplete="off" placeholder={t`e.g. PO`} value={line.route} onChange={(event) => setLine(line.key, { route: event.target.value })} />
                </Field>
                <Field label={t`Frequency`} htmlFor={`rx-frequency-${line.key}`}>
                  <Input id={`rx-frequency-${line.key}`} name={`rx-frequency-${line.key}`} autoComplete="off" placeholder={t`e.g. twice daily`} value={line.frequency} onChange={(event) => setLine(line.key, { frequency: event.target.value })} />
                </Field>
                <Field label={t`Duration`} htmlFor={`rx-duration-${line.key}`}>
                  <Input id={`rx-duration-${line.key}`} name={`rx-duration-${line.key}`} autoComplete="off" placeholder={t`e.g. 5 days`} value={line.duration} onChange={(event) => setLine(line.key, { duration: event.target.value })} />
                </Field>
                <Field label={t`Quantity`} htmlFor={`rx-quantity-${line.key}`}>
                  <Input id={`rx-quantity-${line.key}`} name={`rx-quantity-${line.key}`} autoComplete="off" placeholder={t`e.g. 10 tablets`} value={line.quantity} onChange={(event) => setLine(line.key, { quantity: event.target.value })} />
                </Field>
              </div>
              {lines.length > 1 && (
                <Button variant="ghost" size="sm" type="button" onClick={() => setLines((current) => current.filter((row) => row.key !== line.key))}>
                  <CloseCircleIcon size={14} aria-hidden /> <Trans>Remove line</Trans>
                </Button>
              )}
            </fieldset>
          ))}
        </div>
        <Button variant="outline" size="sm" type="button" className="mt-3" onClick={() => setLines((current) => [...current, emptyLine()])}>
          <AddIcon size={14} aria-hidden /> <Trans>Add medication</Trans>
        </Button>

        {error && (
          <p className="form-hint is-bad" role="alert">
            {error}
          </p>
        )}
        <div className="panel-footer">
          <Button variant="outline" type="button" onClick={onClose}>
            <Trans>Cancel</Trans>
          </Button>
          <Button type="submit">
            <Trans>Record prescription</Trans>
          </Button>
        </div>
      </form>
    </Modal>
  )
}
