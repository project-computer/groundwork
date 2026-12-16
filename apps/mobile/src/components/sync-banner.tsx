import { Pressable, StyleSheet, Text, View } from 'react-native'
import { formatTime, type SyncStatus } from '@groundwork/clinic-core'
import { translate } from '../lib/i18n'
import { useTheme } from './theme'

export interface SyncBannerProps {
  status: SyncStatus
  dirty: boolean
  /** ISO instant of the last settled sync; shown with the synced state. */
  syncedAt?: string
  /** Conflict tap reopens the sheet; passed only while a conflict is pending. */
  onReviewConflict?: () => void
}

// Thunks keep translate() at render time, after locale activation.
const STATUS_LABEL: Record<SyncStatus, () => string> = {
  disabled: () => translate('Sync is off'),
  pending: () => translate('Waiting to sync'),
  syncing: () => translate('Syncing…'),
  synced: () => translate('Synced'),
  offline: () => translate('Offline — changes stay on this device'),
  failed: () => translate('Sync failed — try again'),
  conflict: () => translate('Sync conflict — review needed'),
  revoked: () => translate('This device was revoked'),
}

/** App-level sync status bar (ADR-0040, desktop parity): hidden only
 * while sync is off; every other state is named — syncing, synced (with
 * the time it settled), offline, failed, revoked, and conflict (its
 * resolution sheet is app-level; tapping this bar reopens it). */
export const SyncBanner = ({ status, dirty, syncedAt, onReviewConflict }: SyncBannerProps) => {
  const theme = useTheme()
  if (status === 'disabled') return null
  const alert = status === 'failed' || status === 'conflict' || status === 'revoked'
  const backgroundColor = alert ? theme.destructive : theme.accent
  const color = alert ? theme.primaryForeground : theme.accentForeground
  const label =
    status === 'synced' && dirty
      ? STATUS_LABEL.pending()
      : status === 'synced' && syncedAt
        ? translate('Synced {0}', { 0: formatTime(syncedAt) })
        : STATUS_LABEL[status]()
  if (status === 'conflict' && onReviewConflict) {
    return (
      <Pressable
        testID="sync-banner-review"
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={onReviewConflict}
        style={[styles.root, { backgroundColor }]}
      >
        <Text style={[styles.label, { color }]}>{label}</Text>
      </Pressable>
    )
  }
  return (
    <View style={[styles.root, { backgroundColor }]} accessibilityRole="alert">
      <Text style={[styles.label, { color }]}>{label}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { paddingHorizontal: 16, paddingVertical: 8 },
  label: { fontSize: 13, fontWeight: '600', textAlign: 'center' },
})
