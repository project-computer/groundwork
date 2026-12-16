import { Pressable, StyleSheet, Text, View } from 'react-native'
import type { Session } from '@groundwork/clinic-core'
import { translate } from '../lib/i18n'
import { SAVE_ERROR_STORAGE_FULL } from '../store/mobile-store'
import { useTheme } from './theme'

export interface SaveStatusProps {
  status: Session['saveStatus']
  /** Stable save error code/message (`session.saveError`), when failed. */
  saveError?: string
  /** Re-attempts the failed save; shown only on failure. */
  onRetry?: () => void
}

/**
 * Honest persistence feedback (R-2): mirrors the web save status — quiet
 * idle, "Saving…" while the debounced write is pending, "Saved" once the
 * document is durably stored, and a loud failure with retry. A failed save
 * keeps the document in memory, so the copy says so instead of implying
 * the edit was dropped; a low-storage failure (`storage.full`, R-10)
 * explains the likely cause.
 */
export const SaveStatus = ({ status, saveError, onRetry }: SaveStatusProps) => {
  const theme = useTheme()
  if (status === 'idle') return null
  if (status === 'saving') {
    return (
      <View style={[styles.root, { backgroundColor: theme.accent }]} testID="save-status" accessibilityLiveRegion="polite">
        <Text style={[styles.label, { color: theme.accentForeground }]}>{translate('Saving…')}</Text>
      </View>
    )
  }
  if (status === 'saved') {
    return (
      <View style={[styles.root, { backgroundColor: theme.muted }]} testID="save-status" accessibilityLiveRegion="polite">
        <Text style={[styles.label, { color: theme.mutedForeground }]}>{translate('Saved')}</Text>
      </View>
    )
  }
  const detail =
    saveError === SAVE_ERROR_STORAGE_FULL
      ? translate('Not enough storage on this device. Free up space, then try again — your latest changes are still in the app.')
      : saveError
        ? `${translate('Save failed')} — ${saveError}`
        : translate('Save failed')
  return (
    <View style={[styles.root, { backgroundColor: theme.destructive }]} testID="save-status" accessibilityRole="alert">
      <Text style={[styles.label, { color: theme.primaryForeground }]}>{detail}</Text>
      {onRetry ? (
        <Pressable testID="save-retry" accessibilityRole="button" onPress={onRetry} style={styles.retry}>
          <Text style={[styles.retryLabel, { color: theme.primaryForeground }]}>{translate('Try again')}</Text>
        </Pressable>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  root: { paddingHorizontal: 16, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12 },
  label: { fontSize: 13, fontWeight: '600', textAlign: 'center', flexShrink: 1 },
  retry: { paddingHorizontal: 10, paddingVertical: 4 },
  retryLabel: { fontSize: 13, fontWeight: '700', textDecorationLine: 'underline' },
})
