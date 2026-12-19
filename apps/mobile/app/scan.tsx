import { CameraView, useCameraPermissions } from 'expo-camera'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { findVisit } from '../src/api'
import { useTheme } from '../src/theme'

const VISIT_LINK = /^vetcare:\/\/visit\/([^?]+)/

const Scan = () => {
  const theme = useTheme()
  const router = useRouter()
  const [permission, requestPermission] = useCameraPermissions()
  const [handled, setHandled] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const onScan = async (data: string) => {
    if (handled) return
    setHandled(true)
    const visitId = data.match(VISIT_LINK)?.[1]
    if (visitId === undefined) {
      setError('That is not a VetCare visit code.')
      setHandled(false)
      return
    }
    try {
      const visit = await findVisit(visitId)
      router.replace({
        pathname: '/capture/photo',
        params: {
          visitId,
          ...(visit === null ? {} : { patientId: visit.patient_id }),
        },
      })
    } catch {
      router.replace({
        pathname: '/capture/photo',
        params: { visitId },
      })
    }
  }

  if (permission === null) {
    return (
      <View style={{ flex: 1, padding: theme.spacing.lg }}>
        <Text style={{ color: theme.colors.muted }}>Checking camera…</Text>
      </View>
    )
  }

  if (!permission.granted) {
    return (
      <View
        style={{
          flex: 1,
          gap: theme.spacing.md,
          padding: theme.spacing.lg,
          backgroundColor: theme.colors.background,
        }}
      >
        <Text style={{ color: theme.colors.text }}>
          Camera access is needed to scan the desktop QR code.
        </Text>
        <Pressable
          onPress={() => void requestPermission()}
          style={{
            backgroundColor: theme.colors.primary,
            borderRadius: 12,
            padding: theme.spacing.md,
            alignItems: 'center',
          }}
        >
          <Text style={{ color: '#ffffff', fontWeight: '600' }}>
            Allow camera
          </Text>
        </Pressable>
      </View>
    )
  }

  return (
    <View style={{ flex: 1 }}>
      {error === null ? null : (
        <Text
          style={{
            color: theme.colors.danger,
            padding: theme.spacing.md,
            backgroundColor: theme.colors.background,
          }}
        >
          {error}
        </Text>
      )}
      <CameraView
        style={{ flex: 1 }}
        facing="back"
        barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
        onBarcodeScanned={({ data }) => void onScan(data)}
      />
    </View>
  )
}

export default Scan
