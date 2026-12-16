import { Pressable, StyleSheet, Text, View } from 'react-native'
import {
  SEXES,
  SPECIES,
  type Patient,
  type Sex,
  type Species,
} from '@groundwork/clinic-core'
import { Field } from '../../components/field'
import { useTheme } from '../../components/theme'
import { translate } from '../../lib/i18n'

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

export const emptyPatientDraft = (): PatientDraft => ({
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

export const draftOfPatient = (patient: Patient): PatientDraft => ({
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

const listField = (value: string): string[] =>
  value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)

export const patientPatch = (draft: PatientDraft): Omit<Patient, 'id' | 'ownerId' | 'mrn' | 'version'> => ({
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

const REJECTION_MESSAGES: Record<string, () => string> = {
  'patient.name_required': () => translate('Give the patient a name.'),
  'patient.not_found': () => translate('That patient no longer exists.'),
  'patient.duplicate_id': () => translate('A patient with that id already exists.'),
  'patient.duplicate_mrn': () => translate('A patient with that MRN already exists.'),
  'patient.duplicate_microchip': () => translate('A patient with that microchip number already exists.'),
  'owner.not_found': () => translate('That owner no longer exists.'),
  'owner.name_required': () => translate('Give the owner a name.'),
  'owner.phone_required': () => translate('Give the owner a phone number.'),
}

export const rejectionMessage = (code: string, fallback: string): string =>
  REJECTION_MESSAGES[code]?.() ?? fallback

const ChoiceGroup = <T extends string>({
  options,
  label,
  value,
  onChange,
  testID,
}: {
  options: readonly T[]
  label: string
  value: T
  onChange: (value: T) => void
  testID: string
}) => {
  const theme = useTheme()
  return (
    <View style={styles.root}>
      <Text style={[styles.fieldLabel, { color: theme.mutedForeground }]}>{label}</Text>
      <View style={styles.chips}>
        {options.map((option) => {
          const selected = option === value
          return (
            <Pressable
              key={option}
              testID={`${testID}-${option}`}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => onChange(option)}
              style={[
                styles.chip,
                { borderColor: selected ? theme.primary : theme.inputBorder, backgroundColor: selected ? theme.primary : theme.card },
              ]}
            >
              <Text style={[styles.chipLabel, { color: selected ? theme.primaryForeground : theme.foreground }]}>{option}</Text>
            </Pressable>
          )
        })}
      </View>
    </View>
  )
}

export interface PatientFieldsProps {
  draft: PatientDraft
  onDraftChange: (patch: Partial<PatientDraft>) => void
  idPrefix: string
}

export const PatientFields = ({ draft, onDraftChange: set, idPrefix }: PatientFieldsProps) => (
  <View style={styles.root}>
    <Field label={translate('Patient name')} value={draft.name} onChangeText={(name) => set({ name })} testID={`${idPrefix}-patient-name`} />
    <ChoiceGroup
      label={translate('Species')}
      options={SPECIES}
      value={draft.species}
      onChange={(species) => set({ species })}
      testID={`${idPrefix}-species`}
    />
    <Field label={translate('Breed')} value={draft.breed} onChangeText={(breed) => set({ breed })} testID={`${idPrefix}-breed`} />
    <ChoiceGroup label={translate('Sex')} options={SEXES} value={draft.sex} onChange={(sex) => set({ sex })} testID={`${idPrefix}-sex`} />
    <Field
      label={translate('Birth date')}
      value={draft.birthDate}
      onChangeText={(birthDate) => set({ birthDate })}
      placeholder="YYYY-MM-DD"
      testID={`${idPrefix}-birth-date`}
    />
    <Field
      label={translate('Weight (kg)')}
      value={draft.weightKg}
      onChangeText={(weightKg) => set({ weightKg })}
      keyboardType="decimal-pad"
      testID={`${idPrefix}-weight`}
    />
    <Field label={translate('Microchip')} value={draft.microchip} onChangeText={(microchip) => set({ microchip })} testID={`${idPrefix}-microchip`} />
    <Field
      label={translate('Allergies (comma-separated)')}
      value={draft.allergies}
      onChangeText={(allergies) => set({ allergies })}
      testID={`${idPrefix}-allergies`}
    />
    <Field
      label={translate('Medical alerts (comma-separated)')}
      value={draft.medicalAlerts}
      onChangeText={(medicalAlerts) => set({ medicalAlerts })}
      testID={`${idPrefix}-medical-alerts`}
    />
  </View>
)

const styles = StyleSheet.create({
  root: { gap: 12 },
  fieldLabel: { fontSize: 13, fontWeight: '600' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 },
  chip: { minHeight: 44, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
  chipLabel: { fontSize: 14, fontWeight: '600' },
})
