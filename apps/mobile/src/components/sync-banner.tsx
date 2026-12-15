import { StyleSheet, Text, View } from 'react-native'
import type { SyncStatus } from '@groundwork/clinic-core'
import { translate } from '../lib/i18n'
import { useTheme } from './theme'

export interface SyncBannerProps {
  status: SyncStatus
  dirty: boolean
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

/** App-level sync status bar (ADR-0040): shows whenever sync is configured;
 * quiet only when fully synced and clean. */
export const SyncBanner = ({ status, dirty }: SyncBannerProps) => {
  const theme = useTheme()
  if (status === 'disabled') return null
  if (status === 'synced' && !dirty) return null
  const alert = status === 'failed' || status === 'conflict' || status === 'revoked' || status === 'offline'
  const backgroundColor = alert ? theme.destructive : theme.accent
  const color = alert ? theme.primaryForeground : theme.accentForeground
  return (
    <View style={[styles.root, { backgroundColor }]} accessibilityRole="alert">
      <Text style={[styles.label, { color }]}>{translate(STATUS_LABEL[status])}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { paddingHorizontal: 16, paddingVertical: 8 },
  label: { fontSize: 13, fontWeight: '600', textAlign: 'center' },
})
