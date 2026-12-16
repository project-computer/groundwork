import { useMemo, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import type { ClinicState } from '@groundwork/clinic-core'
import { Field } from '../../components/field'
import { useTheme } from '../../components/theme'
import { translate } from '../../lib/i18n'
import { searchPatients } from '../patients/search'

export interface WalkInFormProps {
  data: ClinicState
  /** Returns the message to show, or null once the walk-in is queued. */
  onSubmit: (patientId: string, reason: string) => string | null
  onCancel: () => void
}

export const WalkInForm = ({ data, onSubmit, onCancel }: WalkInFormProps) => {
  const theme = useTheme()
  const [selectedPatientId, setSelectedPatientId] = useState('')
  const [query, setQuery] = useState('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const searchResults = useMemo(() => (query.trim() ? searchPatients(data, query).results : []), [data, query])
  const selectedPatient = data.patients.find((patient) => patient.id === selectedPatientId)

  const pickPatient = (id: string): void => {
    setSelectedPatientId(id)
    setQuery('')
    setError(null)
  }

  const submit = (): void => {
    if (!selectedPatientId) {
      setError(translate('Choose a patient for the walk-in.'))
      return
    }
    const message = onSubmit(selectedPatientId, reason.trim())
    if (message) setError(message)
    else onCancel()
  }

  if (data.patients.length === 0) {
    return (
      <View style={styles.root}>
        <Text style={[styles.hint, { color: theme.mutedForeground }]}>{translate('No patients yet. Register a patient before adding a walk-in.')}</Text>
        <Pressable testID="walk-in-cancel" accessibilityRole="button" onPress={onCancel} style={styles.cancelLink}>
          <Text style={[styles.cancelLabel, { color: theme.primary }]}>{translate('Cancel walk-in')}</Text>
        </Pressable>
      </View>
    )
  }

  return (
    <View style={styles.root}>
      <Field
        label={translate('Walk-in patient')}
        value={query}
        onChangeText={setQuery}
        placeholder={translate('Search by patient, MRN, owner, phone or microchip')}
        testID="walk-in-search"
      />
      {selectedPatient ? (
        <Text style={[styles.selected, { color: theme.foreground }]} testID="walk-in-selected">
          {selectedPatient.name} • {selectedPatient.mrn}
        </Text>
      ) : null}
      {query.trim() ? (
        searchResults.length === 0 ? (
          <Text style={[styles.hint, { color: theme.mutedForeground }]}>{translate('No matches')}</Text>
        ) : (
          searchResults.map((patient) => (
            <Pressable
              key={patient.id}
              testID={`walk-in-patient-option-${patient.id}`}
              accessibilityRole="button"
              accessibilityState={{ selected: patient.id === selectedPatientId }}
              onPress={() => pickPatient(patient.id)}
              style={[
                styles.patientOption,
                {
                  borderColor: patient.id === selectedPatientId ? theme.primary : theme.border,
                  backgroundColor: patient.id === selectedPatientId ? theme.accent : theme.card,
                },
              ]}
            >
              <Text style={[styles.patientName, { color: theme.foreground }]}>{patient.name}</Text>
              <Text style={[styles.patientMeta, { color: theme.mutedForeground }]}>{patient.mrn}</Text>
            </Pressable>
          ))
        )
      ) : null}
      <Field
        label={translate('Walk-in reason')}
        value={reason}
        onChangeText={setReason}
        placeholder={translate('e.g. Nail trim…')}
        testID="walk-in-reason"
      />
      {error ? (
        <Text style={[styles.error, { color: theme.destructive }]} accessibilityRole="alert" testID="walk-in-error">
          {error}
        </Text>
      ) : null}
      <View style={styles.actions}>
        <Pressable
          testID="walk-in-cancel"
          accessibilityRole="button"
          onPress={onCancel}
          style={[styles.button, styles.outlineButton, { borderColor: theme.inputBorder }]}
        >
          <Text style={[styles.buttonLabel, { color: theme.foreground }]}>{translate('Cancel walk-in')}</Text>
        </Pressable>
        <Pressable testID="walk-in-add" accessibilityRole="button" onPress={submit} style={[styles.button, { backgroundColor: theme.primary }]}>
          <Text style={[styles.buttonLabel, { color: theme.primaryForeground }]}>{translate('Add')}</Text>
        </Pressable>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { gap: 12 },
  hint: { fontSize: 14 },
  selected: { fontSize: 16, fontWeight: '600' },
  patientOption: { minHeight: 56, borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10, gap: 2, justifyContent: 'center' },
  patientName: { fontSize: 16, fontWeight: '600' },
  patientMeta: { fontSize: 13 },
  error: { fontSize: 14, fontWeight: '600' },
  actions: { flexDirection: 'row', gap: 12 },
  button: { flex: 1, minHeight: 52, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  outlineButton: { borderWidth: 1 },
  buttonLabel: { fontSize: 16, fontWeight: '600' },
  cancelLink: { minHeight: 44, justifyContent: 'center' },
  cancelLabel: { fontSize: 15, fontWeight: '600' },
})
