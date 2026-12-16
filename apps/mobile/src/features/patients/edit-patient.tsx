import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import {
  reducer as clinicReducer,
  type Action,
  type Owner,
  type ReducerPorts,
} from '@groundwork/clinic-core'
import { EmptyState } from '../../components/empty-state'
import { Field } from '../../components/field'
import { useTheme } from '../../components/theme'
import { translate } from '../../lib/i18n'
import { useMobileStore } from '../../store/mobile-store'
import { draftOfPatient, emptyPatientDraft, patientPatch, PatientFields, rejectionMessage, type PatientDraft } from './patient-fields'

export interface EditPatientProps {
  patientId: string
  onSaved: () => void
  onCancel: () => void
}

interface OwnerDraft {
  name: string
  phone: string
  email: string
  address: string
}

const emptyOwnerDraft = (): OwnerDraft => ({ name: '', phone: '', email: '', address: '' })

const draftOfOwner = (owner: Owner): OwnerDraft => ({
  name: owner.name,
  phone: owner.phone,
  email: owner.email ?? '',
  address: owner.address ?? '',
})

const ownerChanged = (owner: Owner, draft: OwnerDraft): boolean =>
  owner.name !== draft.name.trim() ||
  owner.phone !== draft.phone.trim() ||
  (owner.email ?? '') !== draft.email.trim() ||
  (owner.address ?? '') !== draft.address.trim()

export const EditPatient = ({ patientId, onSaved, onCancel }: EditPatientProps) => {
  const theme = useTheme()
  const { store, dispatch, newId } = useMobileStore()
  const patient = store.data.patients.find((row) => row.id === patientId)
  const owner = patient ? store.data.owners.find((row) => row.id === patient.ownerId) : undefined
  const [draft, setDraft] = useState<PatientDraft>(() => (patient ? draftOfPatient(patient) : emptyPatientDraft()))
  const [ownerDraft, setOwnerDraftState] = useState<OwnerDraft>(() => (owner ? draftOfOwner(owner) : emptyOwnerDraft()))
  const [prefilledId, setPrefilledId] = useState<string | null>(patient?.id ?? null)
  const [error, setError] = useState<string | null>(null)
  // Mount can precede hydration; adopt records on first arrival.
  if (patient && prefilledId !== patient.id) {
    setPrefilledId(patient.id)
    setDraft(draftOfPatient(patient))
    setOwnerDraftState(owner ? draftOfOwner(owner) : emptyOwnerDraft())
  }

  if (!patient) {
    return (
      <View style={styles.root}>
        <EmptyState icon="person-outline" title={translate('Patient not found')} message={translate('This patient is not on this device yet. Sync and try again.')} />
      </View>
    )
  }

  const set = (patch: Partial<PatientDraft>): void => setDraft({ ...draft, ...patch })
  const setOwnerDraft = (patch: Partial<OwnerDraft>): void => setOwnerDraftState({ ...ownerDraft, ...patch })

  const submit = (): void => {
    if (!draft.name.trim()) {
      setError(translate('Give the patient a name.'))
      return
    }
    const actions: Action[] = []
    if (owner) {
      if (!ownerDraft.name.trim() || !ownerDraft.phone.trim()) {
        setError(translate('An owner needs at least a name and a phone number.'))
        return
      }
      if (ownerChanged(owner, ownerDraft)) {
        actions.push({
          type: 'ownerUpdate',
          id: owner.id,
          patch: {
            name: ownerDraft.name.trim(),
            phone: ownerDraft.phone.trim(),
            email: ownerDraft.email.trim() || undefined,
            address: ownerDraft.address.trim() || undefined,
          },
        })
      }
    }
    actions.push({ type: 'patientUpdate', id: patient.id, patch: patientPatch(draft) })
    // Simulate first so a refusal saves nothing, Owner included.
    const simulationPorts: ReducerPorts = { clock: { now: () => new Date() }, id: { newId } }
    const simulated = actions.reduce((state, action) => clinicReducer(state, action, simulationPorts), store)
    const rejection = simulated.session.lastRejection
    if (rejection && rejection !== store.session.lastRejection) {
      setError(rejectionMessage(rejection.code, rejection.message))
      return
    }
    setError(null)
    for (const action of actions) dispatch(action)
    onSaved()
  }

  return (
    <View style={styles.root}>
      {owner ? (
        <>
          <Text style={[styles.section, { color: theme.foreground }]} accessibilityRole="header">
            {translate('Owner')}
          </Text>
          <Field label={translate('Owner name')} value={ownerDraft.name} onChangeText={(name) => setOwnerDraft({ name })} testID="edit-owner-name" />
          <Field
            label={translate('Owner phone')}
            value={ownerDraft.phone}
            onChangeText={(phone) => setOwnerDraft({ phone })}
            keyboardType="phone-pad"
            testID="edit-owner-phone"
          />
          <Field
            label={translate('Owner email')}
            value={ownerDraft.email}
            onChangeText={(email) => setOwnerDraft({ email })}
            keyboardType="email-address"
            testID="edit-owner-email"
          />
          <Field label={translate('Owner address')} value={ownerDraft.address} onChangeText={(address) => setOwnerDraft({ address })} testID="edit-owner-address" />
        </>
      ) : null}

      <Text style={[styles.section, { color: theme.foreground }]} accessibilityRole="header">
        {translate('Patient details')}
      </Text>
      <PatientFields draft={draft} onDraftChange={set} idPrefix="edit" />
      {error ? (
        <Text style={[styles.error, { color: theme.destructive }]} accessibilityRole="alert" testID="edit-error">
          {error}
        </Text>
      ) : null}
      <View style={styles.actions}>
        <Pressable
          testID="edit-cancel"
          accessibilityRole="button"
          onPress={onCancel}
          style={[styles.button, styles.outlineButton, { borderColor: theme.inputBorder }]}
        >
          <Text style={[styles.buttonLabel, { color: theme.foreground }]}>{translate('Cancel')}</Text>
        </Pressable>
        <Pressable
          testID="edit-submit"
          accessibilityRole="button"
          onPress={submit}
          style={[styles.button, { backgroundColor: theme.primary }]}
        >
          <Text style={[styles.buttonLabel, { color: theme.primaryForeground }]}>{translate('Save changes')}</Text>
        </Pressable>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { gap: 12 },
  section: { fontSize: 17, fontWeight: '600', marginTop: 8 },
  error: { fontSize: 14, fontWeight: '600' },
  actions: { flexDirection: 'row', gap: 12 },
  button: { flex: 1, minHeight: 52, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  outlineButton: { borderWidth: 1 },
  buttonLabel: { fontSize: 16, fontWeight: '600' },
})
