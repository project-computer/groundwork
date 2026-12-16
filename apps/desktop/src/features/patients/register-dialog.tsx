import { useState, type ComponentProps } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { Field } from '@/shared/ui/patterns/fields'
import { Modal } from '@/shared/ui/patterns/modal'
import { reducer, useClinic, type Action } from '@/app/store/store'
import { SEXES, SPECIES, type Patient, type Species, type Sex } from '@/shared/domain/types'
import { Button } from '@/shared/ui/button'
import { Input } from '@/shared/ui/input'
import { Select } from '@/shared/ui/select'
import { DatePicker } from '@/shared/ui/patterns/date-picker'

/**
 * Registration and editing for patients. Search-first per the design plan:
 * a clear path to register when no result is found, owner context captured
 * once and reused for every patient they bring in.
 */

const listField = (value: string) =>
  value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)

/** The label + input pair repeated across both forms. */
const TextField = ({ label, id, ...input }: { label: string; id: string } & ComponentProps<typeof Input>) => (
  <Field label={label} htmlFor={id}>
    <Input id={id} {...input} />
  </Field>
)

export interface PatientDraft {
  name: string
  species: Species
  breed: string
  sex: Sex
  birthDate: string
  weightKg: string
  microchip: string
  allergies: string
  medicalAlerts: string
}

const emptyPatientDraft = (): PatientDraft => ({
  name: '',
  species: 'Dog',
  breed: '',
  sex: 'Unknown',
  birthDate: '',
  weightKg: '',
  microchip: '',
  allergies: '',
  medicalAlerts: '',
})

const draftOfPatient = (patient: Patient): PatientDraft => ({
  name: patient.name,
  species: patient.species,
  breed: patient.breed,
  sex: patient.sex,
  birthDate: patient.birthDate,
  weightKg: patient.weightKg ?? '',
  microchip: patient.microchip ?? '',
  allergies: patient.allergies.join(', '),
  medicalAlerts: patient.medicalAlerts.join(', '),
})

const toPatient = (draft: PatientDraft) => ({
  name: draft.name.trim(),
  species: draft.species,
  breed: draft.breed.trim(),
  sex: draft.sex,
  birthDate: draft.birthDate,
  weightKg: draft.weightKg.trim() || undefined,
  microchip: draft.microchip.trim() || undefined,
  allergies: listField(draft.allergies),
  medicalAlerts: listField(draft.medicalAlerts),
})

/** The patient fieldset shared by registration and editing. */
const PatientFields = ({ draft, setDraft, errorField }: { draft: PatientDraft; setDraft: (draft: PatientDraft) => void; errorField?: string | null }) => {
  const { t } = useLingui()
  const set = (patch: Partial<PatientDraft>) => setDraft({ ...draft, ...patch })
  return (
    <div className="form-grid">
      <TextField label={t`Patient name`} id="patient-name" name="patient-name" autoComplete="off" value={draft.name} aria-invalid={errorField === 'patient-name' || undefined} aria-describedby={errorField === 'patient-name' ? 'register-error' : undefined} onChange={(e) => set({ name: e.target.value })} required />
      <Field label={t`Species`} htmlFor="patient-species">
        <Select id="patient-species" name="species" value={draft.species} onValueChange={(species) => set({ species })} options={SPECIES.map((species) => ({ value: species, label: species }))} />
      </Field>
      <TextField label={t`Breed`} id="patient-breed" name="breed" autoComplete="off" value={draft.breed} onChange={(e) => set({ breed: e.target.value })} />
      <Field label={t`Sex`} htmlFor="patient-sex">
        <Select id="patient-sex" name="sex" value={draft.sex} onValueChange={(sex) => set({ sex })} options={SEXES.map((sex) => ({ value: sex, label: sex }))} />
      </Field>
      <Field label={t`Birth date`} htmlFor="patient-birth">
        <DatePicker id="patient-birth" label={t`Birth date`} value={draft.birthDate} onChange={(birthDate) => set({ birthDate })} onClear={() => set({ birthDate: '' })} />
      </Field>
      <TextField label={t`Weight (kg)`} id="patient-weight" name="weight" inputMode="decimal" autoComplete="off" value={draft.weightKg} onChange={(e) => set({ weightKg: e.target.value })} />
      <TextField label={t`Microchip`} id="patient-microchip" name="microchip" autoComplete="off" spellCheck={false} value={draft.microchip} onChange={(e) => set({ microchip: e.target.value })} />
      <TextField label={t`Allergies (comma-separated)`} id="patient-allergies" name="allergies" autoComplete="off" value={draft.allergies} onChange={(e) => set({ allergies: e.target.value })} />
      <TextField label={t`Medical alerts (comma-separated)`} id="patient-alerts" name="medicalAlerts" autoComplete="off" value={draft.medicalAlerts} onChange={(e) => set({ medicalAlerts: e.target.value })} />
    </div>
  )
}

interface RegisterDialogProps {
  onClose: () => void
  /** Opens the fresh patient's profile after registration. */
  onRegistered: (patientId: string) => void
}

/** Owner + patient registration in one dialog: a new owner or an existing one. */
export const RegisterDialog = ({ onClose, onRegistered }: RegisterDialogProps) => {
  const { data, session, dispatch } = useClinic()
  const { t } = useLingui()
  const [mode, setMode] = useState<'new' | 'existing'>(data.owners.length === 0 ? 'new' : 'existing')
  const [ownerName, setOwnerName] = useState('')
  const [ownerPhone, setOwnerPhone] = useState('')
  const [ownerEmail, setOwnerEmail] = useState('')
  const [ownerAddress, setOwnerAddress] = useState('')
  const [existingOwnerId, setExistingOwnerId] = useState(data.owners[0]?.id ?? '')
  const [draft, setDraft] = useState<PatientDraft>(emptyPatientDraft())
  const [error, setError] = useState<string | null>(null)
  const [errorField, setErrorField] = useState<string | null>(null)

  const fail = (message: string, field: string) => {
    setError(message)
    setErrorField(field)
    document.getElementById(field)?.focus()
  }

  const submit = () => {
    if (!draft.name.trim()) {
      fail(t`Give the patient a name.`, 'patient-name')
      return
    }
    const actions: Action[] = []
    let ownerId = existingOwnerId
    if (mode === 'new') {
      if (!ownerName.trim() || !ownerPhone.trim()) {
        fail(t`An owner needs at least a name and a phone number.`, ownerName.trim() ? 'owner-phone' : 'owner-name')
        return
      }
      ownerId = crypto.randomUUID()
      actions.push({
        type: 'ownerCreate',
        owner: { id: ownerId, name: ownerName.trim(), phone: ownerPhone.trim(), email: ownerEmail.trim() || undefined, address: ownerAddress.trim() || undefined },
      })
    }
    if (!ownerId) {
      fail(t`Choose an owner for this patient.`, 'owner-existing')
      return
    }
    const patientId = crypto.randomUUID()
    actions.push({ type: 'patientCreate', ownerId, patient: { id: patientId, ...toPatient(draft) } })
    // Dispatch-and-see (BUG-04 pattern): a reducer refusal (e.g. duplicate
    // microchip) must not orphan the new Owner or navigate to a Patient
    // that was never created — show the rejection in the dialog instead.
    const simulated = actions.reduce((state, action) => reducer(state, action), { data, session })
    const rejection = simulated.session.lastRejection
    if (rejection && rejection !== session.lastRejection) {
      fail(rejection.message, rejection.code === 'patient.duplicate_microchip' ? 'patient-microchip' : 'patient-name')
      return
    }
    for (const action of actions) dispatch(action)
    onRegistered(patientId)
  }

  return (
    <Modal title={<Trans>Register patient</Trans>} subtitle={<Trans>Owner and patient are recorded together.</Trans>} onClose={onClose} wide>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
      <div className="segmented" role="group" aria-label={t`Owner`}>
        <button type="button" aria-pressed={mode === 'existing'} className={mode === 'existing' ? 'active' : ''} onClick={() => setMode('existing')} disabled={data.owners.length === 0}>
          <Trans>Existing owner</Trans>
        </button>
        <button type="button" aria-pressed={mode === 'new'} className={mode === 'new' ? 'active' : ''} onClick={() => setMode('new')}>
          <Trans>New owner</Trans>
        </button>
      </div>
      {mode === 'new' ? (
        <div className="form-grid">
          <TextField label={t`Owner name`} id="owner-name" name="owner-name" autoComplete="name" value={ownerName} aria-invalid={errorField === 'owner-name' || undefined} aria-describedby={error ? 'register-error' : undefined} onChange={(e) => setOwnerName(e.target.value)} />
          <TextField label={t`Owner phone`} id="owner-phone" name="owner-phone" type="tel" autoComplete="tel" value={ownerPhone} aria-invalid={errorField === 'owner-phone' || undefined} aria-describedby={error ? 'register-error' : undefined} onChange={(e) => setOwnerPhone(e.target.value)} />
          <TextField label={t`Owner email`} id="owner-email" name="owner-email" type="email" autoComplete="email" spellCheck={false} value={ownerEmail} onChange={(e) => setOwnerEmail(e.target.value)} />
          <TextField label={t`Owner address`} id="owner-address" name="owner-address" autoComplete="street-address" value={ownerAddress} onChange={(e) => setOwnerAddress(e.target.value)} />
        </div>
      ) : (
        <Field label={t`Owner`} htmlFor="owner-existing">
          <Select id="owner-existing" name="owner-existing" value={existingOwnerId} onValueChange={setExistingOwnerId} options={data.owners.map((owner) => ({ value: owner.id, label: `${owner.name} · ${owner.phone}` }))} />
        </Field>
      )}
      <hr className="form-divider" />
      <h3 className="form-section-title">
        <Trans>Patient details</Trans>
      </h3>
      <PatientFields draft={draft} setDraft={setDraft} errorField={errorField} />
      {error && (
        <p id="register-error" className="form-hint is-bad" role="alert">
          {error}
        </p>
      )}
      <div className="panel-footer">
        <Button variant="outline" type="button" onClick={onClose}>
          <Trans>Cancel</Trans>
        </Button>
        <Button type="submit" data-testid="register-submit">
          <Trans>Register patient</Trans>
        </Button>
      </div>
      </form>
    </Modal>
  )
}

interface EditPatientDialogProps {
  patient: Patient
  onClose: () => void
}

/** Edits the patient record (identity fields only — the owner is separate). */
export const EditPatientDialog = ({ patient, onClose }: EditPatientDialogProps) => {
  const { dispatch } = useClinic()
  const [draft, setDraft] = useState<PatientDraft>(draftOfPatient(patient))
  return (
    <Modal title={<Trans>Edit patient</Trans>} subtitle={patient.mrn} onClose={onClose} wide>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          dispatch({ type: 'patientUpdate', id: patient.id, patch: toPatient(draft) })
          onClose()
        }}
      >
        <PatientFields draft={draft} setDraft={setDraft} />
        <div className="panel-footer">
          <Button variant="outline" type="button" onClick={onClose}>
            <Trans>Cancel</Trans>
          </Button>
          <Button type="submit">
            <Trans>Save changes</Trans>
          </Button>
        </div>
      </form>
    </Modal>
  )
}
