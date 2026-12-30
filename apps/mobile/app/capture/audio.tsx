import {
  AudioModule,
  RecordingPresets,
  setAudioModeAsync,
  useAudioRecorder,
} from 'expo-audio'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { useCaptureSave } from '../../src/capture/use-capture-save'
import { PrimaryButton } from '../../src/components/PrimaryButton'
import { useTheme } from '../../src/theme'

const AudioCapture = () => {
  const theme = useTheme()
  const router = useRouter()
  const { visitId, patientId } = useLocalSearchParams<{
    visitId: string
    patientId?: string
  }>()
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY)
  const [recording, setRecording] = useState(false)
  const [preview, setPreview] = useState<string | null>(null)
  const { saved, error, setError, save } = useCaptureSave({
    preview,
    visitId,
    patientId,
    mimeType: 'audio/m4a',
    caption: 'Voice note',
  })

  const start = async () => {
    try {
      const permission = await AudioModule.requestRecordingPermissionsAsync()
      if (!permission.granted) {
        setError('Microphone permission is required.')
        return
      }
      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
      })
      await recorder.prepareToRecordAsync()
      recorder.record()
      setRecording(true)
      setError(null)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    }
  }

  const stop = async () => {
    try {
      await recorder.stop()
      setRecording(false)
      setPreview(recorder.uri ?? null)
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
      </Text>

      <View
        style={{
          alignItems: 'center',
          justifyContent: 'center',
          padding: theme.spacing.xl,
          borderRadius: 12,
          borderWidth: 1,
          borderColor: theme.colors.border,
        }}
      >
        <Text style={{ fontSize: 40 }}>{recording ? '●' : '○'}</Text>
        <Text style={{ color: recording ? theme.colors.danger : theme.colors.muted }}>
          {recording ? 'Recording…' : preview === null ? 'Ready' : 'Recorded'}
        </Text>
      </View>

      {error === null ? null : (
        <Text style={{ color: theme.colors.danger }}>{error}</Text>
      )}
      {saved ? (
        <Text style={{ color: theme.colors.primary }}>
          Saved on device and queued for upload.
        </Text>
      ) : null}

      <PrimaryButton
        label={recording ? 'Stop recording' : 'Start recording'}
        onPress={() => void (recording ? stop() : start())}
        style={{
          backgroundColor: recording
            ? theme.colors.danger
            : theme.colors.primary,
        }}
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

export default AudioCapture
