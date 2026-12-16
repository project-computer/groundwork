import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import {
  reducer as clinicReducer,
  type Action,
  type ReducerPorts,
} from '@groundwork/clinic-core'
import { Field } from '../../components/field'
import { SegmentedControl, type SegmentedOption } from '../../components/segmented-control'
import { useTheme } from '../../components/theme'
import { translate } from '../../lib/i18n'
import { emptyPatientDraft, patientPatch, PatientFields, rejectionMessage, type PatientDraft } from './patient-fields'
import { useMobileStore } from '../../store/mobile-store'

export interface RegisterPatientProps {
  /** Opens the fresh Patient's profile after registration. */
  onRegistered: (patientId: string) => void
  onCancel: () => void
}

/**
 * Register an Owner + Patient (W2): the mobile mirror of the web register
 * dialog. The Owner section creates a new Owner or picks an existing one;
 * submit dispatches `ownerCreate` then `patientCreate` through the real
 * reducer. The verdict is learned synchronously by simulating the same
 * actions first (the web pharmacy/encounter dispatch-and-see pattern), so
 * a refusal — duplicate microchip, blank name — shows inline and nothing
 * is created, not even the Owner. Works fully offline; the store's
 * persist effect saves the document locally and sync picks it up later.
 */
export const RegisterPatient = ({ onRegistered, onCancel }: RegisterPatientProps) => {
  const theme = useTheme()
  const { store, dispatch, newId } = useMobileStore()
  const owners = store.data.owners
  // Derived defaults follow the loaded owners until the user picks a mode /
  // owner explicitly (the form can mount before hydration completes).
  const [modeOverride, setModeOverride] = useState<'new' | 'existing' | null>(null)
  const mode = modeOverride ?? (owners.length === 0 ? 'new' : 'existing')
  const [selectedOwnerId, setSelectedOwnerId] = useState<string | null>(null)
  const existingOwnerId = owners.some((owner) => owner.id === selectedOwnerId) ? (selectedOwnerId as string) : (owners[0]?.id ?? '')
  const [ownerName, setOwnerName] = useState('')
  const [ownerPhone, setOwnerPhone] = useState('')
  const [ownerEmail, setOwnerEmail] = useState('')
  const [ownerAddress, setOwnerAddress] = useState('')
  const [draft, setDraft] = useState<PatientDraft>(emptyPatientDraft())
  const [error, setError] = useState<string | null>(null)

  const set = (patch: Partial<PatientDraft>): void => setDraft({ ...draft, ...patch })

  const submit = (): void => {
    if (!draft.name.trim()) {
      setError(translate('Give the patient a name.'))
      return
    }
    const actions: Action[] = []
    let ownerId = existingOwnerId
    if (mode === 'new') {
      if (!ownerName.trim() || !ownerPhone.trim()) {
        setError(translate('An owner needs at least a name and a phone number.'))
        return
      }
      ownerId = newId()
      actions.push({
        type: 'ownerCreate',
        owner: {
          id: ownerId,
          name: ownerName.trim(),
          phone: ownerPhone.trim(),
          email: ownerEmail.trim() || undefined,
          address: ownerAddress.trim() || undefined,
        },
      })
    }
    if (!ownerId) {
      setError(translate('Choose an owner for this patient.'))
      return
    }
    const patientId = newId()
    actions.push({
      type: 'patientCreate',
      ownerId,
      patient: {
        id: patientId,
        ...patientPatch(draft),
      },
    })
    // Simulate first so a refusal creates nothing, Owner included.
    const simulationPorts: ReducerPorts = { clock: { now: () => new Date() }, id: { newId } }
    const simulated = actions.reduce((state, action) => clinicReducer(state, action, simulationPorts), store)
    const rejection = simulated.session.lastRejection
    if (rejection && rejection !== store.session.lastRejection) {
      setError(rejectionMessage(rejection.code, rejection.message))
      return
    }
    setError(null)
    for (const action of actions) dispatch(action)
    onRegistered(patientId)
  }

  const modeOptions: SegmentedOption<'new' | 'existing'>[] =
    owners.length > 0
      ? [
          { label: translate('Existing owner'), value: 'existing' },
          { label: translate('New owner'), value: 'new' },
        ]
      : [{ label: translate('New owner'), value: 'new' }]

  return (
    <View style={styles.root}>
      <Text style={[styles.subtitle, { color: theme.mutedForeground }]}>{translate('Owner and patient are recorded together.')}</Text>

      <Text style={[styles.section, { color: theme.foreground }]} accessibilityRole="header">
        {translate('Owner')}
      </Text>
      <SegmentedControl
        testID="register-owner-mode"
        options={modeOptions}
        value={mode}
        onChange={(value) => setModeOverride(value)}
      />
      {mode === 'new' ? (
        <>
          <Field label={translate('Owner name')} value={ownerName} onChangeText={setOwnerName} testID="register-owner-name" />
          <Field
            label={translate('Owner phone')}
            value={ownerPhone}
            onChangeText={setOwnerPhone}
            keyboardType="phone-pad"
            testID="register-owner-phone"
          />
          <Field
            label={translate('Owner email')}
            value={ownerEmail}
            onChangeText={setOwnerEmail}
            keyboardType="email-address"
            testID="register-owner-email"
          />
          <Field label={translate('Owner address')} value={ownerAddress} onChangeText={setOwnerAddress} testID="register-owner-address" />
        </>
      ) : (
        <View style={styles.root}>
          {owners.map((owner) => {
            const selected = owner.id === existingOwnerId
            return (
              <Pressable
                key={owner.id}
                testID={`register-owner-option-${owner.id}`}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => setSelectedOwnerId(owner.id)}
                style={[
                  styles.ownerOption,
                  {
                    borderColor: selected ? theme.primary : theme.border,
                    backgroundColor: selected ? theme.accent : theme.card,
                  },
                ]}
              >
                <Text style={[styles.ownerName, { color: theme.foreground }]}>{owner.name}</Text>
                <Text style={[styles.ownerPhone, { color: theme.mutedForeground }]}>{owner.phone}</Text>
              </Pressable>
            )
          })}
        </View>
      )}

      <Text style={[styles.section, { color: theme.foreground }]} accessibilityRole="header">
        {translate('Patient details')}
      </Text>
      <PatientFields draft={draft} onDraftChange={set} idPrefix="register" />
      {error ? (
        <Text style={[styles.error, { color: theme.destructive }]} accessibilityRole="alert" testID="register-error">
          {error}
        </Text>
      ) : null}
      <View style={styles.actions}>
        <Pressable
          testID="register-cancel"
          accessibilityRole="button"
          onPress={onCancel}
          style={[styles.button, styles.outlineButton, { borderColor: theme.inputBorder }]}
        >
          <Text style={[styles.buttonLabel, { color: theme.foreground }]}>{translate('Cancel')}</Text>
        </Pressable>
        <Pressable
          testID="register-submit"
          accessibilityRole="button"
          onPress={submit}
          style={[styles.button, { backgroundColor: theme.primary }]}
        >
          <Text style={[styles.buttonLabel, { color: theme.primaryForeground }]}>{translate('Register patient')}</Text>
        </Pressable>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { gap: 12 },
  subtitle: { fontSize: 14, lineHeight: 20 },
  section: { fontSize: 17, fontWeight: '600', marginTop: 8 },
  ownerOption: { minHeight: 56, borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10, gap: 2, justifyContent: 'center' },
  ownerName: { fontSize: 16, fontWeight: '600' },
  ownerPhone: { fontSize: 13 },
  error: { fontSize: 14, fontWeight: '600' },
  actions: { flexDirection: 'row', gap: 12 },
  button: { flex: 1, minHeight: 52, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  outlineButton: { borderWidth: 1 },
  buttonLabel: { fontSize: 16, fontWeight: '600' },
})
