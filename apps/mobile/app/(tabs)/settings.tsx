import { Pressable, Text } from 'react-native'
import { Trans, useLingui } from '@lingui/react/macro'
import { useMobileStore } from '../../src/store/mobile-store'
import { Card, Screen, SectionTitle, themeStyles } from '../../src/components/ui'
import { useTheme } from '../../src/theme'
import { i18n } from '../../src/i18n'

export default function SettingsScreen() {
  const { t } = useLingui()
  const theme = useTheme()
  const styles = themeStyles(theme)
  const { session, syncNow, setLocale } = useMobileStore()
  const config = session.syncConfig

  return (
    <Screen>
      <SectionTitle>
        <Trans>Settings</Trans>
      </SectionTitle>
      <Card>
        <Text style={{ color: theme.text }}>
          <Trans>Server</Trans>: {config?.url ?? '—'}
        </Text>
        <Text style={{ color: theme.text }}>
          <Trans>Device</Trans>: {config?.deviceName ?? session.syncDeviceId ?? '—'}
        </Text>
        <Text style={{ color: theme.muted }}>
          <Trans>Sync status</Trans>: {session.syncStatus}
          {session.syncedAt ? ` · ${session.syncedAt}` : ''}
        </Text>
        {session.syncError ? <Text style={styles.errorText}>{session.syncError}</Text> : null}
      </Card>
      <Pressable accessibilityRole="button" onPress={syncNow} style={styles.primaryButton}>
        <Text style={styles.primaryButtonText}>
          <Trans>Sync now</Trans>
        </Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        onPress={() => setLocale(i18n.locale === 'th' ? 'en' : 'th')}
        style={[styles.primaryButton, { backgroundColor: theme.card, borderWidth: 1, borderColor: theme.border }]}
      >
        <Text style={{ color: theme.text, fontSize: 16, fontWeight: '600' }}>{i18n.locale === 'th' ? 'English' : t`ไทย`}</Text>
      </Pressable>
      <Text style={{ color: theme.muted }}>
        <Trans>This build is read-only. Clinical and pharmacy changes stay on the desktop app for now.</Trans>
      </Text>
    </Screen>
  )
}
