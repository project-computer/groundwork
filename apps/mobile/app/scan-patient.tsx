import { useRef, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { useRouter } from 'expo-router'
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera'
import { Trans, useLingui } from '@lingui/react/macro'
import { useMobileStore } from '../src/store/mobile-store'
import { Screen, themeStyles } from '../src/components/ui'
import { useTheme } from '../src/theme'

export default function ScanPatientScreen() {
  const { t } = useLingui()
  const theme = useTheme()
  const styles = themeStyles(theme)
  const router = useRouter()
  const { data } = useMobileStore()
  const [permission, requestPermission] = useCameraPermissions()
  const handled = useRef(false)
  const [message, setMessage] = useState('')

  if (!permission) {
    return (
      <Screen>
        <Text style={{ color: theme.muted }}>
          <Trans>Checking camera permission…</Trans>
        </Text>
      </Screen>
    )
  }
  if (!permission.granted) {
    return (
      <Screen>
        <Text style={{ color: theme.text }}>
          <Trans>Camera permission is needed to scan a patient code.</Trans>
        </Text>
        <Pressable accessibilityRole="button" onPress={() => void requestPermission()} style={styles.primaryButton}>
          <Text style={styles.primaryButtonText}>
            <Trans>Allow camera</Trans>
          </Text>
        </Pressable>
      </Screen>
    )
  }

  const onScanned = (result: BarcodeScanningResult) => {
    if (handled.current) return
    handled.current = true
    const code = result.data.trim()
    const patient = data.patients.find((p) => p.mrn === code || p.microchip?.toLowerCase() === code.toLowerCase())
    if (patient) {
      router.replace(`/patients/${patient.id}`)
      return
    }
    setMessage(t`No patient matches this code.`)
    setTimeout(() => {
      handled.current = false
    }, 1500)
  }

  return (
    <View style={{ flex: 1 }}>
      <CameraView
        barcodeScannerSettings={{ barcodeTypes: ['qr', 'code128', 'ean13', 'ean8', 'upc_a'] }}
        onBarcodeScanned={onScanned}
        style={{ flex: 1 }}
      />
      <View style={{ padding: 16, backgroundColor: theme.background }}>
        <Text style={{ color: theme.text }}>
          <Trans>Scan an MRN or microchip code.</Trans>
        </Text>
        {message ? <Text style={styles.errorText}>{message}</Text> : null}
      </View>
    </View>
  )
}
