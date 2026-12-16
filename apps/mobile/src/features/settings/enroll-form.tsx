import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { Field } from '../../components/field'
import { useTheme } from '../../components/theme'
import { translate } from '../../lib/i18n'
import { useMobileStore } from '../../store/mobile-store'
import { usePharmacyStore } from '../../store/pharmacy-store'

export interface EnrollFormProps {
  /** Called after a successful enrollment (the first pull has run). */
  onEnrolled?: () => void
  /** Which tenant this device joins: the clinic (#R2) or the pharmacy
   * (#89) — same phone, separate registration/token per tenant. */
  target?: 'clinic' | 'pharmacy'
}

/** Device enrollment form (ADR-0040/0042): the clinic administrator's token
 * is entered once, traded for this device's own token, then forgotten.
 * Copy says "this device" — this is provisioning, not a user login. Shown
 * by the enroll route, which Settings opens as a modal. */
export const EnrollForm = ({ onEnrolled, target = 'clinic' }: EnrollFormProps) => {
  const theme = useTheme()
  const clinic = useMobileStore()
  const pharmacy = usePharmacyStore()
  const enroll = target === 'pharmacy' ? pharmacy.enroll : clinic.enroll
  const [url, setUrl] = useState('')
  const [adminToken, setAdminToken] = useState('')
  const [deviceName, setDeviceName] = useState('Phone')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async (): Promise<void> => {
    setError(null)
    setBusy(true)
    const result = await enroll({ url: url.trim(), adminToken: adminToken.trim(), deviceName: deviceName.trim() || 'Phone' })
    setBusy(false)
    if (!result.ok) {
      setError(result.message)
      return
    }
    // Write-then-forget ends here: the administrator token leaves the form.
    setAdminToken('')
    onEnrolled?.()
  }

  return (
    <View style={styles.root}>
      <Text style={[styles.body, { color: theme.mutedForeground }]}>
        {translate('Enter the sync server address and administrator token from your clinic. This device will receive its own token; the administrator token is not stored.')}
      </Text>
      <Field label={translate('Server address')} value={url} onChangeText={setUrl} placeholder="https://sync.example.com" testID="enroll-url" />
      <Field label={translate('Administrator token')} value={adminToken} onChangeText={setAdminToken} secureTextEntry testID="enroll-token" />
      <Field label={translate('Device name')} value={deviceName} onChangeText={setDeviceName} testID="enroll-name" />
      {error ? (
        <Text style={[styles.error, { color: theme.destructive }]} accessibilityRole="alert" testID="enroll-error">
          {error}
        </Text>
      ) : null}
      <Pressable
        testID="enroll-submit"
        accessibilityRole="button"
        disabled={busy || !url.trim() || !adminToken.trim()}
        onPress={() => void submit()}
        style={[styles.button, { backgroundColor: theme.primary, opacity: busy ? 0.6 : 1 }]}
      >
        <Text style={[styles.buttonLabel, { color: theme.primaryForeground }]}>{translate('Enroll this device')}</Text>
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { gap: 12 },
  body: { fontSize: 14, lineHeight: 20 },
  error: { fontSize: 14, fontWeight: '600' },
  button: { minHeight: 52, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  buttonLabel: { fontSize: 16, fontWeight: '700' },
})
