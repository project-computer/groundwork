import { useRouter } from 'expo-router'
import { useState } from 'react'
import {
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native'
import { defaultApiBaseUrl, enrolDevice } from '../src/auth'
import { useTheme } from '../src/theme'

const Enrol = () => {
  const theme = useTheme()
  const router = useRouter()
  const [url, setUrl] = useState(defaultApiBaseUrl)
  const [deviceName, setDeviceName] = useState('')
  const [enrolmentToken, setEnrolmentToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const connect = async () => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await enrolDevice({ url, deviceName, enrolmentToken })
      router.replace('/(tabs)/active-visits')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(false)
    }
  }

  const inputStyle = {
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 10,
    padding: theme.spacing.md,
    color: theme.colors.text,
    backgroundColor: theme.colors.card,
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.colors.background }}
      contentContainerStyle={{ padding: theme.spacing.lg, gap: theme.spacing.md }}
      keyboardShouldPersistTaps="handled"
    >
      <Text style={{ color: theme.colors.text, fontSize: 18, fontWeight: '600' }}>
        Connect this device
      </Text>
      <Text style={{ color: theme.colors.muted }}>
        Enter the clinic server address and the clinic enrolment token. This
        device receives its own revocable token after enrolment.
      </Text>

      <View style={{ gap: 6 }}>
        <Text style={{ color: theme.colors.text }}>Server address</Text>
        <TextInput
          value={url}
          onChangeText={setUrl}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          placeholder="https://api.example.com"
          placeholderTextColor={theme.colors.muted}
          style={inputStyle}
          accessibilityLabel="Server address"
        />
      </View>

      <View style={{ gap: 6 }}>
        <Text style={{ color: theme.colors.text }}>Device name</Text>
        <TextInput
          value={deviceName}
          onChangeText={setDeviceName}
          autoCapitalize="words"
          placeholder="e.g. Ward tablet"
          placeholderTextColor={theme.colors.muted}
          style={inputStyle}
          accessibilityLabel="Device name"
        />
      </View>

      <View style={{ gap: 6 }}>
        <Text style={{ color: theme.colors.text }}>Enrolment token</Text>
        <TextInput
          value={enrolmentToken}
          onChangeText={setEnrolmentToken}
          autoCapitalize="none"
          autoCorrect={false}
          secureTextEntry
          placeholder="Paste the clinic enrolment token"
          placeholderTextColor={theme.colors.muted}
          style={inputStyle}
          accessibilityLabel="Enrolment token"
        />
      </View>

      {error === null ? null : (
        <Text style={{ color: theme.colors.danger }} accessibilityRole="alert">
          {error}
        </Text>
      )}

      <Pressable
        onPress={() => void connect()}
        disabled={busy}
        style={{
          backgroundColor: theme.colors.primary,
          borderRadius: 12,
          padding: theme.spacing.md,
          alignItems: 'center',
          opacity: busy ? 0.6 : 1,
        }}
      >
        <Text style={{ color: '#ffffff', fontWeight: '600' }}>
          {busy ? 'Connecting…' : 'Connect device'}
        </Text>
      </Pressable>
    </ScrollView>
  )
}

export default Enrol
