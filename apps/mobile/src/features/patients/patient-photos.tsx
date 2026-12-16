import { useState } from 'react'
import { Image, Modal, Pressable, StyleSheet, Text, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import {
  formatBytes,
  formatClinicDate,
  PhotoError,
  reducer as clinicReducer,
  type Attachment,
  type ReducerPorts,
} from '@groundwork/clinic-core'
import { EmptyState } from '../../components/empty-state'
import { useTheme } from '../../components/theme'
import { translate } from '../../lib/i18n'
import { useMobileStore, type PhotoSourceResult } from '../../store/mobile-store'
import { PhotoRefusal, sharesStoredBytes, validatePhotoCandidate } from './photo-pipeline'

export interface PatientPhotosProps {
  patientId: string
}

// Codes map to translated copy; unmapped falls back to the reducer message.
const rejectionMessage = (code: string, fallback: string): string => {
  const source: Record<string, string> = {
    'attachment.duplicate': 'This exact photo is already attached to this patient.',
    'patient.not_found': 'That patient no longer exists — the photo was not saved.',
  }
  const message = source[code]
  return message ? translate(message) : fallback
}

const refusalMessage = (error: unknown): string => {
  if (error instanceof PhotoRefusal) {
    if (error.code === 'attachment.duplicate') return translate('This exact photo is already attached to this patient.')
    if (error.code === 'photo.too_large') return translate('File is larger than 5 MB — compress it or attach a photo instead.')
    return translate('That file is not a supported photo.')
  }
  if (error instanceof PhotoError) return translate('File is larger than 5 MB — compress it or attach a photo instead.')
  return translate('Could not store the photo. Try again.')
}

// Non-URI keys name bytes absent from this device.
const attachmentUri = (attachment: Attachment): string | null => {
  const key = attachment.storageKey
  return key && key.includes('://') ? key : null
}

interface PhotoTileProps {
  attachment: Attachment
  onPress: () => void
}


const PhotoTile = ({ attachment, onPress }: PhotoTileProps) => {
  const theme = useTheme()
  const [missing, setMissing] = useState(false)
  const uri = attachmentUri(attachment)
  const label = attachment.caption || formatClinicDate(attachment.createdAt)
  return (
    <Pressable
      testID={`photo-tile-${attachment.id}`}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={[styles.tile, { borderColor: theme.border, backgroundColor: theme.card }]}
    >
      {uri && !missing ? (
        <Image
          source={{ uri }}
          style={styles.tileImage}
          resizeMode="cover"
          accessibilityIgnoresInvertColors
          onError={() => setMissing(true)}
        />
      ) : (
        <View style={styles.tileMissing}>
          <Ionicons name="image-outline" size={28} color={theme.mutedForeground} />
          <Text style={[styles.tileMissingLabel, { color: theme.mutedForeground }]}>{translate('Photo missing on this device')}</Text>
        </View>
      )}
      <Text style={[styles.tileLabel, { color: theme.foreground }]} numberOfLines={1}>
        {label}
      </Text>
      <Text style={[styles.tileMeta, { color: theme.mutedForeground }]}>{formatBytes(attachment.bytes)}</Text>
    </Pressable>
  )
}

// Local-only bytes (ADR-0042(5)): validate → store → attachmentAdd.
export const PatientPhotos = ({ patientId }: PatientPhotosProps) => {
  const theme = useTheme()
  const { store, dispatch, newId, photoStore, photoSource, fingerprint } = useMobileStore()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [viewingId, setViewingId] = useState<string | null>(null)
  const [confirmingRemove, setConfirmingRemove] = useState(false)

  const attachments = store.data.attachments
    .filter((attachment) => attachment.patientId === patientId && attachment.kind === 'photo')
    .toSorted((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
  const viewing = attachments.find((attachment) => attachment.id === viewingId)
  const canAdd = Boolean(photoStore && photoSource && fingerprint) && !busy

  const deleteIfUnshared = async (attachment: Attachment): Promise<void> => {
    if (!photoStore || !attachment.storageKey) return
    if (sharesStoredBytes(store.data.attachments, attachment)) return
    try {
      await photoStore.deletePhoto(attachment.storageKey)
    } catch {
      // Row already gone; a failed delete only orphans the file.
    }
  }

  const addFromSource = async (source: 'camera' | 'library'): Promise<void> => {
    if (!photoStore || !photoSource || !fingerprint || busy) return
    setBusy(true)
    setError(null)
    try {
      const result: PhotoSourceResult = source === 'camera' ? await photoSource.capturePhoto() : await photoSource.pickPhoto()
      if (result.status === 'cancelled') return
      if (result.status === 'denied') {
        setError(
          translate(
            result.source === 'camera'
              ? 'Camera permission denied. Allow camera access in Settings, or choose a photo from your library instead.'
              : 'Photo library permission denied. Allow photo access in Settings to attach a photo.',
          ),
        )
        return
      }
      let validated
      try {
        validated = await validatePhotoCandidate(result.candidate, store.data.attachments, patientId, fingerprint)
      } catch (refusal) {
        setError(refusalMessage(refusal))
        return
      }
      const stored = await photoStore.putPhoto(validated.bytes, validated.mime)
      const attachment: Attachment = {
        id: newId(),
        patientId,
        kind: 'photo',
        caption: '',
        mime: validated.mime,
        bytes: stored.size,
        storage: 'local-file',
        storageKey: stored.storageKey,
        contentHash: stored.contentHash,
        createdAt: new Date().toISOString(),
      }
      // Reducer refusal must not leave just-stored bytes behind.
      const simulationPorts: ReducerPorts = { clock: { now: () => new Date() }, id: { newId } }
      const simulated = clinicReducer(store, { type: 'attachmentAdd', attachment }, simulationPorts)
      dispatch({ type: 'attachmentAdd', attachment })
      const rejection = simulated.session.lastRejection
      if (rejection && rejection !== store.session.lastRejection) {
        await deleteIfUnshared(attachment)
        setError(rejectionMessage(rejection.code, rejection.message))
      }
    } catch (storeError) {
      setError(refusalMessage(storeError))
    } finally {
      setBusy(false)
    }
  }

  const removeViewing = async (): Promise<void> => {
    if (!viewing) return
    const attachment = viewing
    dispatch({ type: 'attachmentRemove', id: attachment.id })
    setViewingId(null)
    setConfirmingRemove(false)
    await deleteIfUnshared(attachment)
  }

  const openViewer = (id: string): void => {
    setConfirmingRemove(false)
    setViewingId(id)
  }

  return (
    <View style={styles.root}>
      <Text style={[styles.deviceLabel, { color: theme.mutedForeground }]} testID="photo-device-label">
        {translate('On this device')}
      </Text>
      <Text style={[styles.hint, { color: theme.mutedForeground }]}>{translate('Photos stay on this device. They are not uploaded or synced.')}</Text>

      <View style={styles.actions}>
        <Pressable
          testID="photo-capture"
          accessibilityRole="button"
          disabled={!canAdd}
          accessibilityState={{ disabled: !canAdd }}
          onPress={() => void addFromSource('camera')}
          style={[styles.action, { backgroundColor: theme.primary, opacity: canAdd ? 1 : 0.5 }]}
        >
          <Text style={[styles.actionLabel, { color: theme.primaryForeground }]}>{translate('Take photo')}</Text>
        </Pressable>
        <Pressable
          testID="photo-pick"
          accessibilityRole="button"
          disabled={!canAdd}
          accessibilityState={{ disabled: !canAdd }}
          onPress={() => void addFromSource('library')}
          style={[styles.action, { borderColor: theme.inputBorder, opacity: canAdd ? 1 : 0.5 }]}
        >
          <Text style={[styles.actionLabel, { color: theme.foreground }]}>{translate('Choose photo')}</Text>
        </Pressable>
      </View>

      {busy ? (
        <Text style={[styles.hint, { color: theme.mutedForeground }]} testID="photo-busy">
          {translate('Storing…')}
        </Text>
      ) : null}
      {error ? (
        <Text style={[styles.error, { color: theme.destructive }]} accessibilityRole="alert" testID="photo-error">
          {error}
        </Text>
      ) : null}

      {attachments.length === 0 ? (
        <EmptyState icon="image-outline" title={translate('No photos yet')} message={translate('Add a photo to keep it with this patient.')} />
      ) : (
        <View style={styles.grid}>
          {attachments.map((attachment) => (
            <PhotoTile key={attachment.id} attachment={attachment} onPress={() => openViewer(attachment.id)} />
          ))}
        </View>
      )}

      <Modal visible={Boolean(viewing)} transparent animationType="fade" onRequestClose={() => setViewingId(null)}>
        {viewing ? (
          <View style={[styles.viewer, { backgroundColor: theme.background }]}>
            <View style={styles.viewerHeader}>
              <Text style={[styles.viewerTitle, { color: theme.foreground }]} accessibilityRole="header">
                {viewing.caption || formatClinicDate(viewing.createdAt)}
              </Text>
              <Pressable testID="photo-viewer-close" accessibilityRole="button" onPress={() => setViewingId(null)} style={styles.viewerClose}>
                <Text style={[styles.viewerCloseLabel, { color: theme.primary }]}>{translate('Close')}</Text>
              </Pressable>
            </View>
            {attachmentUri(viewing) ? (
              <Image source={{ uri: attachmentUri(viewing) ?? undefined }} style={styles.viewerImage} resizeMode="contain" accessibilityIgnoresInvertColors />
            ) : (
              <View style={styles.viewerMissing}>
                <Ionicons name="image-outline" size={48} color={theme.mutedForeground} />
                <Text style={[styles.hint, { color: theme.mutedForeground }]}>{translate('Photo missing on this device')}</Text>
              </View>
            )}
            <Text style={[styles.detail, { color: theme.mutedForeground }]} testID="photo-viewer-meta">
              {formatClinicDate(viewing.createdAt)} · {formatBytes(viewing.bytes)} · {translate('On this device')}
            </Text>
            {confirmingRemove ? (
              <View style={styles.root}>
                <Text style={[styles.detail, { color: theme.foreground }]} accessibilityRole="alert">
                  {translate('Remove this photo from this device? This cannot be undone.')}
                </Text>
                <View style={styles.actions}>
                  <Pressable
                    testID="photo-remove-confirm"
                    accessibilityRole="button"
                    onPress={() => void removeViewing()}
                    style={[styles.action, { backgroundColor: theme.destructive }]}
                  >
                    <Text style={[styles.actionLabel, { color: theme.primaryForeground }]}>{translate('Remove')}</Text>
                  </Pressable>
                  <Pressable
                    testID="photo-remove-cancel"
                    accessibilityRole="button"
                    onPress={() => setConfirmingRemove(false)}
                    style={[styles.action, { borderColor: theme.inputBorder }]}
                  >
                    <Text style={[styles.actionLabel, { color: theme.foreground }]}>{translate('Cancel')}</Text>
                  </Pressable>
                </View>
              </View>
            ) : (
              <Pressable
                testID="photo-remove"
                accessibilityRole="button"
                onPress={() => setConfirmingRemove(true)}
                style={[styles.action, styles.removeAction, { borderColor: theme.inputBorder }]}
              >
                <Text style={[styles.actionLabel, { color: theme.destructive }]}>{translate('Remove')}</Text>
              </Pressable>
            )}
          </View>
        ) : null}
      </Modal>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { gap: 12 },
  deviceLabel: { fontSize: 13, fontWeight: '700', textTransform: 'uppercase' },
  hint: { fontSize: 13 },
  error: { fontSize: 14, fontWeight: '600' },
  actions: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  action: { minHeight: 44, borderWidth: 1, borderRadius: 10, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
  removeAction: { alignSelf: 'flex-start' },
  actionLabel: { fontSize: 15, fontWeight: '600' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  tile: { width: 104, borderWidth: 1, borderRadius: 12, padding: 6, gap: 4 },
  tileImage: { width: 90, height: 90, borderRadius: 8 },
  tileMissing: { width: 90, height: 90, borderRadius: 8, alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: 4 },
  tileMissingLabel: { fontSize: 10, textAlign: 'center' },
  tileLabel: { fontSize: 12, fontWeight: '600' },
  tileMeta: { fontSize: 11 },
  viewer: { flex: 1, padding: 16, gap: 12, justifyContent: 'center' },
  viewerHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  viewerTitle: { fontSize: 18, fontWeight: '700', flex: 1 },
  viewerClose: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' },
  viewerCloseLabel: { fontSize: 15, fontWeight: '600' },
  viewerImage: { width: '100%', height: '55%' },
  viewerMissing: { alignItems: 'center', justifyContent: 'center', gap: 8, height: '40%' },
  detail: { fontSize: 14 },
})
