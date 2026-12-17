import { StyleSheet, Text, View } from 'react-native'
import { formatDate } from '@groundwork/clinic-core/lib/format'
import { useTheme } from '../../components/theme'
import { translate } from '../../lib/i18n'

export interface SyncGate {
  message: string
  lastSyncedAt?: string
}

/** Why a finalizing pharmacy action is refused right now, and when this device
 * last synced. Derived from the same session as the sync banner, so they agree. */
export const SyncGateNotice = ({ gate }: { gate?: SyncGate | null }) => {
  const theme = useTheme()
  if (!gate) return null
  return (
    <View testID="sync-gate-notice" style={[styles.notice, { borderColor: theme.destructive }]}>
      <Text style={[styles.message, { color: theme.destructive }]} accessibilityRole="alert">
        {gate.message}
      </Text>
      <Text style={[styles.meta, { color: theme.mutedForeground }]}>
        {gate.lastSyncedAt ? `${translate('Last synced')}: ${formatDate(gate.lastSyncedAt)}` : translate('This device has not synced yet.')}
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  notice: { borderWidth: 1, borderRadius: 10, padding: 10, gap: 2 },
  message: { fontSize: 14, fontWeight: '600' },
  meta: { fontSize: 13 },
})
