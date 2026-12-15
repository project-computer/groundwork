import { Pressable, StyleSheet, Text, View } from 'react-native'
import { Trans } from '@lingui/react/macro'
import { CLINIC_STATE_COLLECTIONS } from '@clinic-core/domain/types'
import { useMobileStore } from '../store/mobile-store'
import { useTheme } from '../theme'

/**
 * Sync conflict surface (ADR-0042): same explicit choice as desktop —
 * keep this device's version (deliberate overwrite) or use the server copy
 * (drop local edits). Nothing is merged automatically. Collection-count
 * differences are the summary, mirroring the desktop banner.
 */
export const ConflictBanner = () => {
  const theme = useTheme()
  const { data, session, dispatch } = useMobileStore()
  const conflict = session.syncConflict
  if (!conflict) return null

  const diffs = conflict.document
    ? CLINIC_STATE_COLLECTIONS.map((key) => `${key}: ${conflict.document?.[key].length ?? 0} → ${data[key].length}`).filter((line) => !line.endsWith('→ 0') || true)
    : []

  return (
    <View style={[styles.card, { backgroundColor: theme.card, borderColor: '#b3261e' }]} accessibilityRole="alert">
      <Text style={[styles.title, { color: theme.text }]}>
        <Trans>Another device changed the data.</Trans>
      </Text>
      <Text style={{ color: theme.muted }}>
        {conflict.document ? diffs.join(' · ') : <Trans>Server copy could not be fetched. Try syncing again.</Trans>}
      </Text>
      <View style={styles.row}>
        <Pressable
          accessibilityRole="button"
          disabled={!conflict.document}
          onPress={() => dispatch({ type: 'syncResolve', choice: 'local' })}
          style={[styles.button, { backgroundColor: theme.primary, opacity: conflict.document ? 1 : 0.5 }]}
        >
          <Text style={styles.buttonText}>
            <Trans>Keep this device’s version</Trans>
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          disabled={!conflict.document}
          onPress={() => dispatch({ type: 'syncResolve', choice: 'server' })}
          style={[styles.button, { borderColor: theme.border, borderWidth: 1, opacity: conflict.document ? 1 : 0.5 }]}
        >
          <Text style={{ color: theme.text, fontWeight: '600' }}>
            <Trans>Use the other device’s version</Trans>
          </Text>
        </Pressable>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 16, padding: 14, gap: 8, margin: 16, marginBottom: 0 },
  title: { fontSize: 16, fontWeight: '700' },
  row: { flexDirection: 'row', gap: 10, flexWrap: 'wrap' },
  button: { borderRadius: 12, paddingVertical: 10, paddingHorizontal: 12 },
  buttonText: { color: '#ffffff', fontWeight: '700' },
})
