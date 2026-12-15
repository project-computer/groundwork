import { useEffect, useState } from 'react'
import { useLocalSearchParams } from 'expo-router'
import { Image, Pressable, ScrollView, Text, View } from 'react-native'
import { Trans, useLingui } from '@lingui/react/macro'
import * as ImagePicker from 'expo-image-picker'
import * as Crypto from 'expo-crypto'
import { formatClinicDate } from '@clinic-core/lib/format'
import { useMobileStore } from '../../src/store/mobile-store'
import { photoExists, photoUri, savePhotoFromBase64 } from '../../src/platform/photos'
import { Card, Screen, SectionTitle } from '../../src/components/ui'
import { useTheme } from '../../src/theme'

export default function PatientDetailScreen() {
  const { t } = useLingui()
  const theme = useTheme()
  const { id } = useLocalSearchParams<{ id: string }>()
  const { data, dispatch, session } = useMobileStore()
  const [photoUris, setPhotoUris] = useState<Record<string, string | null>>({})
  const patient = data.patients.find((p) => p.id === id)
  const owner = patient ? data.owners.find((o) => o.id === patient.ownerId) : undefined
  const visits = patient ? data.visits.filter((v) => v.patientId === patient.id).sort((a, b) => b.openedAt.localeCompare(a.openedAt)) : []
  const attachments = patient ? data.attachments.filter((a) => a.patientId === patient.id) : []

  useEffect(() => {
    let alive = true
    void (async () => {
      const entries = await Promise.all(
        attachments.map(async (a) => [a.id, a.storageKey && (await photoExists(a.storageKey)) ? photoUri(a.storageKey) : null] as const),
      )
      if (alive) setPhotoUris(Object.fromEntries(entries))
    })()
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, attachments.length])

  const addPhoto = async (fromCamera: boolean) => {
    if (!patient) return
    const permission = fromCamera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync()
    if (!permission.granted) return
    const options = { base64: true, quality: 0.82 } as const
    const result = fromCamera ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], ...options })
    const asset = result.canceled ? undefined : result.assets[0]
    if (!asset?.base64) return
    const saved = await savePhotoFromBase64(asset.base64)
    dispatch({
      type: 'attachmentAdd',
      attachment: {
        id: Crypto.randomUUID(),
        patientId: patient.id,
        visitId: visits[0]?.id,
        kind: 'photo',
        caption: '',
        mime: asset.mimeType ?? 'image/jpeg',
        bytes: saved.bytes,
        storage: 'local-file',
        storageKey: saved.storageKey,
        contentHash: saved.contentHash,
        createdAt: new Date().toISOString(),
      },
    })
  }

  if (!patient) {
    return (
      <Screen>
        <Text style={{ color: theme.muted }}>
          <Trans>Patient not found.</Trans>
        </Text>
      </Screen>
    )
  }

  return (
    <ScrollView style={{ backgroundColor: theme.background }}>
      <Screen>
        <SectionTitle>{patient.name}</SectionTitle>
        <Card>
          <Text style={{ color: theme.muted }}>
            {patient.mrn} · {patient.species} · {patient.sex}
          </Text>
          {patient.breed ? <Text style={{ color: theme.text }}>{patient.breed}</Text> : null}
          {patient.microchip ? (
            <Text style={{ color: theme.text }}>
              <Trans>Microchip</Trans>: {patient.microchip}
            </Text>
          ) : null}
          <Text style={{ color: theme.text }}>
            <Trans>Owner</Trans>: {owner?.name ?? '—'} {owner?.phone ?? ''}
          </Text>
          {patient.allergies.length > 0 ? (
            <Text style={{ color: theme.text }}>
              <Trans>Allergies</Trans>: {patient.allergies.join(', ')}
            </Text>
          ) : null}
          {patient.medicalAlerts.length > 0 ? (
            <Text style={{ color: theme.text }}>
              <Trans>Medical alerts</Trans>: {patient.medicalAlerts.join(', ')}
            </Text>
          ) : null}
        </Card>
        <SectionTitle>
          <Trans>Photos</Trans>
        </SectionTitle>
        <Text style={{ color: theme.muted }}>
          <Trans>Photos taken here stay on this device for now — they do not sync yet.</Trans>
        </Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Pressable accessibilityRole="button" onPress={() => void addPhoto(true)} style={{ borderWidth: 1, borderColor: theme.border, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 14, backgroundColor: theme.card }}>
            <Text style={{ color: theme.text, fontWeight: '600' }}>
              <Trans>Take photo</Trans>
            </Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => void addPhoto(false)} style={{ borderWidth: 1, borderColor: theme.border, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 14, backgroundColor: theme.card }}>
            <Text style={{ color: theme.text, fontWeight: '600' }}>
              <Trans>Choose photo</Trans>
            </Text>
          </Pressable>
        </View>
        {session.lastRejection ? <Text style={{ color: '#b3261e', fontSize: 14 }}>{session.lastRejection.message}</Text> : null}
        {attachments.length === 0 ? (
          <Text style={{ color: theme.muted }}>
            <Trans>No photos yet.</Trans>
          </Text>
        ) : (
          attachments.map((a) => (
            <Card key={a.id}>
              {photoUris[a.id] ? (
                <Image source={{ uri: photoUris[a.id] ?? undefined }} style={{ width: '100%', height: 180, borderRadius: 12 }} resizeMode="cover" />
              ) : (
                <Text style={{ color: theme.muted }}>
                  <Trans>Photo is not on this device.</Trans>
                </Text>
              )}
              <Text style={{ color: theme.muted }}>{a.caption || formatClinicDate(a.createdAt)}</Text>
            </Card>
          ))
        )}
        <SectionTitle>
          <Trans>Visits</Trans>
        </SectionTitle>
        {visits.length === 0 ? (
          <Text style={{ color: theme.muted }}>
            <Trans>No visits yet.</Trans>
          </Text>
        ) : (
          visits.map((v) => (
            <Card key={v.id}>
              <Text style={{ color: theme.text, fontWeight: '600' }}>{formatClinicDate(v.openedAt)}</Text>
              <Text style={{ color: theme.muted }}>{v.cc || v.assessment.notes}</Text>
            </Card>
          ))
        )}
      </Screen>
    </ScrollView>
  )
}
