import { StyleSheet, Text, View } from 'react-native'
import { formatTime, type SyncStatus } from '@groundwork/clinic-core'
import { translate } from '../lib/i18n'
import { useTheme } from './theme'

export interface SyncBannerProps {
  status: SyncStatus
  dirty: boolean
  /** ISO instant of the last settled sync; shown with the synced state. */
  syncedAt?: string
}

const STATUS_LABEL: Record<SyncStatus, string> = {
  disabled: 'Sync is off',
  pending: 'Waiting to sync',
  syncing: 'Syncing…',
  synced: 'Synced',
  offline: 'Offline — changes stay on this device',
  failed: 'Sync failed — try again',
  conflict: 'Sync conflict — review needed',
  revoked: 'This device was revoked',
}

/** App-level sync status bar (ADR-0040, desktop parity): hidden only
 * while sync is off; every other state is named — syncing, synced (with
 * the time it settled), offline, failed, revoked, and conflict (signal
 * only here; its resolution sheet is a later issue). */
export const SyncBanner = ({ status, dirty, syncedAt }: SyncBannerProps) => {
  const theme = useTheme()
  if (status === 'disabled') return null
  const alert = status === 'failed' || status === 'conflict' || status === 'revoked'
  const backgroundColor = alert ? theme.destructive : theme.accent
  const color = alert ? theme.primaryForeground : theme.accentForeground
  const label =
    status === 'synced' && dirty
      ? translate(STATUS_LABEL.pending)
      : status === 'synced' && syncedAt
        ? translate('Synced {0}', { 0: formatTime(syncedAt) })
        : translate(STATUS_LABEL[status])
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
