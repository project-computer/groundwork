import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import type { Patient, PharmacyAction, Visit } from '@groundwork/clinic-core'
import { useTheme } from '../../components/theme'
import { translate } from '../../lib/i18n'

export interface VisitPrescriptionProps {
  visit: Visit
  patient?: Patient
  onDispatch: (action: PharmacyAction) => void
  onOpenPharmacy?: () => void
}

/** Turns the Visit's RX section into a pharmacy prescription (the Visit keeps
 * what the prescriber wrote; dispensing is a separate record). */
export const VisitPrescription = ({ visit, patient, onDispatch, onOpenPharmacy }: VisitPrescriptionProps) => {
  const theme = useTheme()
  const [created, setCreated] = useState(false)
  if (visit.rx.items.length === 0) return null

  const create = (): void => {
    onDispatch({
      type: 'prescriptionCreate',
      prescription: {
        patientName: patient?.name ?? '',
        species: patient?.species,
        lines: visit.rx.items.map((item) => ({
          medication: item.medication,
          dose: item.dose || undefined,
          route: item.route || undefined,
          frequency: item.frequency || undefined,
          duration: item.duration || undefined,
          quantity: item.quantity || undefined,
          instructions: item.instructions || undefined,
        })),
      },
    })
    setCreated(true)
  }

  return (
    <View style={[styles.root, { borderColor: theme.border }]}>
      <Text style={[styles.title, { color: theme.foreground }]} accessibilityRole="header">
        {translate('Pharmacy')}
      </Text>
      <Text style={[styles.body, { color: theme.mutedForeground }]}>
        {created ? translate('Prescription sent to the pharmacy.') : translate("Turn this visit's RX into a prescription to dispense.")}
      </Text>
      <Pressable testID="visit-create-prescription" accessibilityRole="button" onPress={create} style={[styles.button, { backgroundColor: theme.primary }]}>
        <Text style={[styles.buttonLabel, { color: theme.primaryForeground }]}>{translate('Create prescription')}</Text>
      </Pressable>
      {created && onOpenPharmacy ? (
        <Pressable testID="visit-open-pharmacy" accessibilityRole="button" onPress={onOpenPharmacy} style={[styles.button, styles.outline, { borderColor: theme.border }]}>
          <Text style={[styles.buttonLabel, { color: theme.primary }]}>{translate('Open pharmacy')}</Text>
        </Pressable>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  root: { borderWidth: 1, borderRadius: 12, padding: 12, gap: 8, marginTop: 12 },
  title: { fontSize: 17, fontWeight: '600' },
  body: { fontSize: 14 },
  button: { minHeight: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  outline: { backgroundColor: 'transparent', borderWidth: 1 },
  buttonLabel: { fontSize: 15, fontWeight: '600' },
})
