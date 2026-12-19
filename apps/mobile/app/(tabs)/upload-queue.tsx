import { useFocusEffect } from 'expo-router'
import { useCallback, useState } from 'react'
import { FlatList, Pressable, Text, View } from 'react-native'
import { uploadMedia, uploadPending } from '../../src/services/media-uploader'
import {
  listMedia,
  type MediaQueueRow,
} from '../../src/storage/database'
import { useTheme } from '../../src/theme'

const STATUS_COLOR: Record<MediaQueueRow['status'], string> = {
  pending: '#b45309',
  uploading: '#1d4ed8',
  uploaded: '#047857',
  failed: '#be123c',
}

const UploadQueue = () => {
  const theme = useTheme()
  const [rows, setRows] = useState<MediaQueueRow[]>([])
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    setRows(await listMedia())
  }, [])

  useFocusEffect(
    useCallback(() => {
      void load()
    }, [load]),
  )

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true)
    try {
      await action()
    } finally {
      setBusy(false)
      await load()
    }
  }

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: theme.colors.background,
        padding: theme.spacing.lg,
      }}
    >
      <Pressable
        disabled={busy}
        onPress={() => void run(uploadPending)}
        style={{
          backgroundColor: theme.colors.primary,
          borderRadius: 12,
          padding: theme.spacing.md,
          alignItems: 'center',
          marginBottom: theme.spacing.lg,
          opacity: busy ? 0.6 : 1,
        }}
      >
        <Text style={{ color: '#ffffff', fontWeight: '600' }}>
          {busy ? 'Uploading…' : 'Upload everything pending'}
        </Text>
      </Pressable>

      <FlatList
        data={rows}
        keyExtractor={(row) => row.attachment_id}
        ListEmptyComponent={
          <Text style={{ color: theme.colors.muted }}>
            Nothing waiting to upload.
          </Text>
        }
        renderItem={({ item }) => (
          <View
            style={{
              backgroundColor: theme.colors.card,
              borderColor: theme.colors.border,
              borderWidth: 1,
              borderRadius: 12,
              padding: theme.spacing.md,
              marginBottom: theme.spacing.sm,
            }}
          >
            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <Text style={{ color: theme.colors.text, fontWeight: '600' }}>
                {item.caption || item.attachment_id.slice(0, 8)}
              </Text>
              <Text style={{ color: STATUS_COLOR[item.status] }}>
                {item.status}
              </Text>
            </View>
            <Text style={{ color: theme.colors.muted, marginTop: 4 }}>
              visit {item.visit_id.slice(0, 8)} · attempts {item.attempts}
            </Text>
            {item.last_error === null ? null : (
              <Text style={{ color: theme.colors.danger, marginTop: 4 }}>
                {item.last_error}
              </Text>
            )}
            {item.status === 'failed' ? (
              <Pressable
                onPress={() => void run(() => uploadMedia(item))}
                style={{
                  alignSelf: 'flex-start',
                  marginTop: 8,
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                  borderRadius: 8,
                  paddingHorizontal: 10,
                  paddingVertical: 4,
                }}
              >
                <Text style={{ color: theme.colors.text }}>Retry</Text>
              </Pressable>
            ) : null}
          </View>
        )}
      />
    </View>
  )
}

export default UploadQueue
