import { useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { Field, NativeSelect } from '@/shared/ui/patterns/fields'
import { Modal } from '@/shared/ui/patterns/modal'
import { useClinic } from '@/app/store/store'
import { SEXES, SPECIES, type Patient, type Species, type Sex } from '@/shared/domain/types'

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
      <Field label={t`Patient name`} htmlFor="patient-name">
        <input id="patient-name" name="patient-name" autoComplete="off" className="input" value={draft.name} onChange={(e) => set({ name: e.target.value })} required />
      </Field>
      <Field label={t`Species`} htmlFor="patient-species">
        <NativeSelect id="patient-species" value={draft.species} onChange={(e) => set({ species: e.target.value as Species })}>
          {SPECIES.map((species) => (
            <option key={species} value={species}>
              {species}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field label={t`Breed`} htmlFor="patient-breed">
        <input id="patient-breed" name="breed" autoComplete="off" className="input" value={draft.breed} onChange={(e) => set({ breed: e.target.value })} />
      </Field>
      <Field label={t`Sex`} htmlFor="patient-sex">
        <NativeSelect id="patient-sex" value={draft.sex} onChange={(e) => set({ sex: e.target.value as Sex })}>
          {SEXES.map((sex) => (
            <option key={sex} value={sex}>
              {sex}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field label={t`Birth date`} htmlFor="patient-birth">
        <input id="patient-birth" name="birthDate" type="date" className="input" value={draft.birthDate} onChange={(e) => set({ birthDate: e.target.value })} />
      </Field>
      <Field label={t`Weight (kg)`} htmlFor="patient-weight">
        <input id="patient-weight" name="weight" className="input" inputMode="decimal" autoComplete="off" value={draft.weightKg} onChange={(e) => set({ weightKg: e.target.value })} />
      </Field>
      <Field label={t`Microchip`} htmlFor="patient-microchip">
        <input id="patient-microchip" name="microchip" autoComplete="off" spellCheck={false} className="input" value={draft.microchip} onChange={(e) => set({ microchip: e.target.value })} />
      </Field>
      <Field label={t`Allergies (comma-separated)`} htmlFor="patient-allergies">
        <input id="patient-allergies" name="allergies" autoComplete="off" className="input" value={draft.allergies} onChange={(e) => set({ allergies: e.target.value })} />
      </Field>
      <Field label={t`Medical alerts (comma-separated)`} htmlFor="patient-alerts">
        <input id="patient-alerts" name="medicalAlerts" autoComplete="off" className="input" value={draft.medicalAlerts} onChange={(e) => set({ medicalAlerts: e.target.value })} />
      </Field>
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
      <div className="segmented" role="tablist" aria-label={t`Owner`}>
        <button type="button" role="tab" aria-selected={mode === 'existing'} className={mode === 'existing' ? 'active' : ''} onClick={() => setMode('existing')} disabled={data.owners.length === 0}>
          <Trans>Existing owner</Trans>
        </button>
        <button type="button" role="tab" aria-selected={mode === 'new'} className={mode === 'new' ? 'active' : ''} onClick={() => setMode('new')}>
          <Trans>New owner</Trans>
        </button>
      </div>
      {mode === 'new' ? (
        <div className="form-grid">
          <Field label={t`Owner name`} htmlFor="owner-name">
            <input id="owner-name" name="owner-name" autoComplete="name" className="input" value={ownerName} onChange={(e) => setOwnerName(e.target.value)} />
          </Field>
          <Field label={t`Owner phone`} htmlFor="owner-phone">
            <input id="owner-phone" name="owner-phone" type="tel" autoComplete="tel" className="input" value={ownerPhone} onChange={(e) => setOwnerPhone(e.target.value)} />
          </Field>
          <Field label={t`Owner email`} htmlFor="owner-email">
            <input id="owner-email" name="owner-email" type="email" autoComplete="email" spellCheck={false} className="input" value={ownerEmail} onChange={(e) => setOwnerEmail(e.target.value)} />
          </Field>
          <Field label={t`Owner address`} htmlFor="owner-address">
            <input id="owner-address" name="owner-address" autoComplete="street-address" className="input" value={ownerAddress} onChange={(e) => setOwnerAddress(e.target.value)} />
          </Field>
        </div>
      ) : (
        <Field label={t`Owner`} htmlFor="owner-existing">
          <NativeSelect id="owner-existing" value={existingOwnerId} onChange={(e) => setExistingOwnerId(e.target.value)}>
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
        <button type="button" className="button secondary" onClick={onClose}>
          <Trans>Cancel</Trans>
        </button>
        <button type="button" className="button primary" data-testid="register-submit" onClick={submit}>
          <Trans>Register patient</Trans>
        </button>
      </div>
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
      <PatientFields draft={draft} setDraft={setDraft} />
      <div className="panel-footer">
        <button type="button" className="button secondary" onClick={onClose}>
          <Trans>Cancel</Trans>
        </button>
        <button
          type="button"
          className="button primary"
          onClick={() => {
            dispatch({ type: 'patientUpdate', id: patient.id, patch: toPatient(draft) })
            onClose()
          }}
        >
          <Trans>Save changes</Trans>
        </button>
      </div>
    </Modal>
  )
}
