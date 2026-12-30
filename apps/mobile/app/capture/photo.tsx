import * as ImageManipulator from 'expo-image-manipulator'
import * as ImagePicker from 'expo-image-picker'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useState } from 'react'
import { Image, Pressable, Text, View } from 'react-native'
import { useCaptureSave } from '../../src/capture/use-capture-save'
import { PrimaryButton } from '../../src/components/PrimaryButton'
import { useTheme } from '../../src/theme'

const PhotoCapture = () => {
  const theme = useTheme()
  const router = useRouter()
  const { visitId, patientId } = useLocalSearchParams<{
    visitId: string
    patientId?: string
  }>()
  const [preview, setPreview] = useState<string | null>(null)
  const { saved, setSaved, error, setError, save } = useCaptureSave({
    preview,
    visitId,
    patientId,
    mimeType: 'image/webp',
    caption: 'Clinical photo',
  })

  const capture = async () => {
    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync()
      if (!permission.granted) {
        setError('Camera permission is required.')
        return
      }
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        quality: 0.8,
      })
      const asset = result.assets?.[0]
      if (result.canceled || asset === undefined) return
      const compressed = await ImageManipulator.manipulateAsync(
        asset.uri,
        [],
        { compress: 0.65, format: ImageManipulator.SaveFormat.WEBP },
      )
      setPreview(compressed.uri)
      setSaved(false)
      setError(null)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    }
  }

  return (
    <View
      style={{
        flex: 1,
        gap: theme.spacing.md,
        padding: theme.spacing.lg,
        backgroundColor: theme.colors.background,
      }}
    >
      <Text style={{ color: theme.colors.muted }}>
        Visit {visitId ?? 'unknown'}
        {patientId === undefined ? '' : ` · patient ${patientId.slice(0, 8)}`}
      </Text>
      {preview === null ? (
        <View
          style={{
            aspectRatio: 4 / 3,
            borderRadius: 12,
            borderWidth: 1,
            borderStyle: 'dashed',
            borderColor: theme.colors.border,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Text style={{ color: theme.colors.muted }}>No photo yet</Text>
        </View>
      ) : (
        <Image
          source={{ uri: preview }}
          style={{ width: '100%', aspectRatio: 4 / 3, borderRadius: 12 }}
        />
      )}

      {error === null ? null : (
        <Text style={{ color: theme.colors.danger }}>{error}</Text>
      )}
      {saved ? (
        <Text style={{ color: theme.colors.primary }}>
          Saved on device and queued for upload.
        </Text>
      ) : null}

      <PrimaryButton
        label={preview === null ? 'Take photo' : 'Retake'}
        onPress={() => void capture()}
      />

      {preview === null ? null : (
        <Pressable
          onPress={() => void save()}
          style={{
            borderWidth: 1,
            borderColor: theme.colors.primary,
            borderRadius: 12,
            padding: theme.spacing.md,
            alignItems: 'center',
          }}
        >
          <Text style={{ color: theme.colors.primary, fontWeight: '600' }}>
            Save to visit
          </Text>
        </Pressable>
      )}

      {saved ? (
        <Pressable
          onPress={() => router.back()}
          style={{ padding: theme.spacing.md, alignItems: 'center' }}
        >
          <Text style={{ color: theme.colors.muted }}>Back to visits</Text>
        </Pressable>
      ) : null}
    </View>
  )
}

export default PhotoCapture
