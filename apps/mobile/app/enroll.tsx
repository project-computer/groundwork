import { useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'
import { useRouter } from 'expo-router'
import { Trans, useLingui } from '@lingui/react/macro'
import { createEmptyClinicState } from '@clinic-core/domain/types'
import { loadDocument } from '../src/platform/sqlite'
import { loadSyncMeta, saveSyncConfig, saveSyncMeta } from '../src/platform/secure-store'
import { registerDevice } from '../src/platform/transport'
import { parseClinicState } from '@clinic-core/validation/parse'
import { useMobileStore } from '../src/store/mobile-store'
import { Screen, SectionTitle, themeStyles } from '../src/components/ui'
import { useTheme } from '../src/theme'

/**
 * Device enrollment (not a user login — VetCare has no staff accounts).
 * The administrator token is used once to provision this device, then
 * replaced by the device token in SecureStore, exactly like desktop.
 */
export default function EnrollScreen() {
  const { t } = useLingui()
  const theme = useTheme()
  const styles = themeStyles(theme)
  const router = useRouter()
  const { dispatch } = useMobileStore()
  const [url, setUrl] = useState('')
  const [adminToken, setAdminToken] = useState('')
  const [deviceName, setDeviceName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const connect = async () => {
    setBusy(true)
    setError('')
    try {
      const meta = await loadSyncMeta()
      const existing = parseClinicState(loadDocument('clinic_state'))
      const clinicId = existing?.clinic.id ?? createEmptyClinicState().clinic.id
      const name = deviceName.trim() || 'Mobile device'
      const result = await registerDevice({ url: url.trim(), token: adminToken.trim() || undefined, deviceName: name }, clinicId, meta.deviceId, name)
      if (!result.ok) {
        setError(result.reason === 'network' ? t`Could not reach the server. Check the URL and your connection.` : (result.message ?? t`Enrollment was refused by the server.`))
        return
      }
      const config = { url: url.trim(), token: result.registration.token, deviceName: name, clinicId }
      await saveSyncConfig(config)
      await saveSyncMeta({ ...meta, serverVersion: 0, dirty: meta.dirty })
      dispatch({ type: 'syncConfigure', url: config.url, deviceName: name, token: config.token, clinicId })
      router.replace('/')
    } catch {
      setError(t`Could not reach the server. Check the URL and your connection.`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Screen>
      <SectionTitle>
        <Trans>Connect this device</Trans>
      </SectionTitle>
      <View>
        <Text style={{ color: theme.muted, marginBottom: 6 }}>
          <Trans>Sync server URL</Trans>
        </Text>
        <TextInput
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          onChangeText={setUrl}
          placeholder="https://sync.example.com"
          placeholderTextColor={theme.muted}
          style={styles.input}
          value={url}
        />
      </View>
      <View>
        <Text style={{ color: theme.muted, marginBottom: 6 }}>
          <Trans>Administrator token (used once)</Trans>
        </Text>
        <TextInput
          autoCapitalize="none"
          autoCorrect={false}
          onChangeText={setAdminToken}
          placeholder="vt_…"
          placeholderTextColor={theme.muted}
          secureTextEntry
          style={styles.input}
          value={adminToken}
        />
      </View>
      <View>
        <Text style={{ color: theme.muted, marginBottom: 6 }}>
          <Trans>Device name</Trans>
        </Text>
        <TextInput onChangeText={setDeviceName} placeholder={t`Mobile device`} placeholderTextColor={theme.muted} style={styles.input} value={deviceName} />
      </View>
      {error ? <Text style={styles.errorText}>{error}</Text> : null}
      <Pressable accessibilityRole="button" disabled={busy || !url.trim()} onPress={() => void connect()} style={styles.primaryButton}>
        <Text style={styles.primaryButtonText}>{busy ? t`Connecting…` : t`Connect`}</Text>
      </Pressable>
    </Screen>
  )
}
