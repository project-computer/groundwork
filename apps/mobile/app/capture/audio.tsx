import {
  AudioModule,
  RecordingPresets,
  setAudioModeAsync,
  useAudioRecorder,
} from 'expo-audio'
import * as Crypto from 'expo-crypto'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { findVisit } from '../../src/api'
import { enqueueMedia } from '../../src/storage/database'
import {
  extensionForMime,
  fileSize,
  persistMediaFile,
} from '../../src/storage/media'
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
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)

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

  const save = async () => {
    if (preview === null || visitId === undefined) return
    try {
      const resolvedPatientId =
        patientId ?? (await findVisit(visitId))?.patient_id
      if (resolvedPatientId === undefined) {
        throw new Error('Could not resolve the patient for this visit.')
      }
      const attachmentId = Crypto.randomUUID()
      const mimeType = 'audio/m4a'
      const fileUri = await persistMediaFile(
        preview,
        attachmentId,
        extensionForMime(mimeType),
      )
      const byteSize = await fileSize(fileUri)
      await enqueueMedia({
        attachment_id: attachmentId,
        visit_id: visitId,
        patient_id: resolvedPatientId,
        file_uri: fileUri,
        mime_type: mimeType,
        byte_size: byteSize,
        caption: 'Voice note',
      })
      setSaved(true)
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

      <Pressable
        onPress={() => void (recording ? stop() : start())}
        style={{
          backgroundColor: recording ? theme.colors.danger : theme.colors.primary,
          borderRadius: 12,
          padding: theme.spacing.md,
          alignItems: 'center',
        }}
      >
        <Text style={{ color: '#ffffff', fontWeight: '600' }}>
          {recording ? 'Stop recording' : 'Start recording'}
        </Text>
      </Pressable>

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
