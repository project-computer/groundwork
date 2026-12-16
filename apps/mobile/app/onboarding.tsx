import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { Field } from '../src/components/field'
import { Screen } from '../src/components/screen'
import { useTheme } from '../src/components/theme'
import { translate } from '../src/lib/i18n'
import { useMobileStore } from '../src/store/mobile-store'

/** First run (ADR-0046): naming the clinic is the only thing the app
 * needs before the tabs open — everything stays on this device and sync
 * is optional afterwards (Settings). Mirrors the web onboarding fields
 * and defaults (`apps/desktop/src/features/onboarding`): the timezone
 * starts at the device default the empty document carries. There is no
 * pharmacy field: the mobile app has no pharmacy document/store yet
 * (Phase 4), so there is nothing to set up here. Submitting dispatches
 * `clinicUpdate` through the real reducer; the store's persist effect
 * saves the document and the gate then routes to the tabs. */
const OnboardingScreen = () => {
  const theme = useTheme()
  const { store, dispatch } = useMobileStore()
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [address, setAddress] = useState('')
  const [timezone, setTimezone] = useState(store.data.clinic.timezone)
  const [error, setError] = useState<string | null>(null)

  const start = (): void => {
    if (!name.trim()) {
      setError(translate('Give the clinic a name to continue.'))
      return
    }
    dispatch({
      type: 'clinicUpdate',
      patch: {
        name: name.trim(),
        phone: phone.trim(),
        address: address.trim(),
        timezone: timezone.trim() || store.data.clinic.timezone || 'UTC',
        setupComplete: true,
      },
    })
  }

  return (
    <Screen title={translate('Welcome to VetCare')}>
      <Text style={[styles.body, { color: theme.mutedForeground }]}>
        {translate('Name your clinic to open the workspace. You can change this later in Settings.')}
      </Text>
      <Field
        label={translate('Clinic name')}
        value={name}
        onChangeText={setName}
        placeholder={translate('e.g. Baan Sathorn Animal Clinic')}
        testID="onboarding-name"
      />
      <Field label={translate('Phone')} value={phone} onChangeText={setPhone} keyboardType="phone-pad" testID="onboarding-phone" />
      <Field label={translate('Address')} value={address} onChangeText={setAddress} testID="onboarding-address" />
      <Field label={translate('Timezone')} value={timezone} onChangeText={setTimezone} autoCapitalize="none" testID="onboarding-timezone" />
      {error ? (
        <Text style={[styles.error, { color: theme.destructive }]} accessibilityRole="alert" testID="onboarding-error">
          {error}
        </Text>
      ) : null}
      <Pressable
        testID="onboarding-start"
        accessibilityRole="button"
        onPress={start}
        style={[styles.button, { backgroundColor: theme.primary }]}
      >
        <Text style={[styles.buttonLabel, { color: theme.primaryForeground }]}>{translate('Open workspace')}</Text>
      </Pressable>
      <View style={styles.notes}>
        <Text style={[styles.note, { color: theme.mutedForeground }]}>{translate('Works offline')}</Text>
        <Text style={[styles.note, { color: theme.mutedForeground }]}>{translate('English & Thai')}</Text>
      </View>
    </Screen>
  )
}

const styles = StyleSheet.create({
  body: { fontSize: 14, lineHeight: 20 },
  error: { fontSize: 14, fontWeight: '600' },
  button: { minHeight: 52, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  buttonLabel: { fontSize: 16, fontWeight: '700' },
  notes: { flexDirection: 'row', gap: 16, justifyContent: 'center' },
  note: { fontSize: 12, fontWeight: '600' },
})

export default OnboardingScreen
