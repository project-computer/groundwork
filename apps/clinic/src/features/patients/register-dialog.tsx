import { useState, type ComponentProps } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { Field, NativeSelect } from '@/shared/ui/patterns/fields'
import { Modal } from '@/shared/ui/patterns/modal'
import { useClinic } from '@/app/store/store'
import { SEXES, SPECIES, type Patient, type Species, type Sex } from '@/shared/domain/types'
import { Button } from '@/shared/ui/button'
import { Input } from '@/shared/ui/input'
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
const PatientFields = ({ draft, setDraft }: { draft: PatientDraft; setDraft: (draft: PatientDraft) => void }) => {
  const { t } = useLingui()
  const set = (patch: Partial<PatientDraft>) => setDraft({ ...draft, ...patch })
  return (
    <div className="form-grid">
      <TextField label={t`Patient name`} id="patient-name" name="patient-name" autoComplete="off" value={draft.name} onChange={(e) => set({ name: e.target.value })} required />
      <Field label={t`Species`} htmlFor="patient-species">
        <NativeSelect id="patient-species" name="species" value={draft.species} onChange={(e) => set({ species: e.target.value as Species })}>
          {SPECIES.map((species) => (
            <option key={species} value={species}>
              {species}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <TextField label={t`Breed`} id="patient-breed" name="breed" autoComplete="off" value={draft.breed} onChange={(e) => set({ breed: e.target.value })} />
      <Field label={t`Sex`} htmlFor="patient-sex">
        <NativeSelect id="patient-sex" name="sex" value={draft.sex} onChange={(e) => set({ sex: e.target.value as Sex })}>
          {SEXES.map((sex) => (
            <option key={sex} value={sex}>
              {sex}
            </option>
          ))}
        </NativeSelect>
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
  const { data, dispatch } = useClinic()
  const { t } = useLingui()
  const [mode, setMode] = useState<'new' | 'existing'>(data.owners.length === 0 ? 'new' : 'existing')
  const [ownerName, setOwnerName] = useState('')
  const [ownerPhone, setOwnerPhone] = useState('')
  const [ownerEmail, setOwnerEmail] = useState('')
  const [ownerAddress, setOwnerAddress] = useState('')
  const [existingOwnerId, setExistingOwnerId] = useState(data.owners[0]?.id ?? '')
  const [draft, setDraft] = useState<PatientDraft>(emptyPatientDraft())
  const [error, setError] = useState<string | null>(null)

  const submit = () => {
    if (!draft.name.trim()) {
      setError(t`Give the patient a name.`)
      return
    }
    let ownerId = existingOwnerId
    if (mode === 'new') {
      if (!ownerName.trim() || !ownerPhone.trim()) {
        setError(t`An owner needs at least a name and a phone number.`)
        return
      }
      ownerId = crypto.randomUUID()
      dispatch({
        type: 'ownerCreate',
        owner: { id: ownerId, name: ownerName.trim(), phone: ownerPhone.trim(), email: ownerEmail.trim() || undefined, address: ownerAddress.trim() || undefined },
      })
    }
    if (!ownerId) {
      setError(t`Choose an owner for this patient.`)
      return
    }
    const patientId = crypto.randomUUID()
    dispatch({ type: 'patientCreate', ownerId, patient: { id: patientId, ...toPatient(draft) } })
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
          <TextField label={t`Owner name`} id="owner-name" name="owner-name" autoComplete="name" value={ownerName} onChange={(e) => setOwnerName(e.target.value)} />
          <TextField label={t`Owner phone`} id="owner-phone" name="owner-phone" type="tel" autoComplete="tel" value={ownerPhone} onChange={(e) => setOwnerPhone(e.target.value)} />
          <TextField label={t`Owner email`} id="owner-email" name="owner-email" type="email" autoComplete="email" spellCheck={false} value={ownerEmail} onChange={(e) => setOwnerEmail(e.target.value)} />
          <TextField label={t`Owner address`} id="owner-address" name="owner-address" autoComplete="street-address" value={ownerAddress} onChange={(e) => setOwnerAddress(e.target.value)} />
        </div>
      ) : (
        <Field label={t`Owner`} htmlFor="owner-existing">
          <NativeSelect id="owner-existing" name="owner-existing" value={existingOwnerId} onChange={(e) => setExistingOwnerId(e.target.value)}>
            {data.owners.map((owner) => (
              <option key={owner.id} value={owner.id}>
                {owner.name} · {owner.phone}
              </option>
            ))}
          </NativeSelect>
        </Field>
      )}
      <hr className="form-divider" />
      <PatientFields draft={draft} setDraft={setDraft} />
      {error && (
        <p className="form-hint is-bad" role="alert">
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
