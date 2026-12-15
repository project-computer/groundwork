import { useState } from 'react'
import { Pressable, Text } from 'react-native'
import { Trans, useLingui } from '@lingui/react/macro'
import { useMobileStore } from '../../src/store/mobile-store'
import { shareClinicBackup } from '../../src/platform/backup'
import { ensureNotificationPermission, scheduleAppointmentReminders } from '../../src/platform/notifications'
import { Card, Screen, SectionTitle, themeStyles } from '../../src/components/ui'
import { useTheme } from '../../src/theme'
import { i18n } from '../../src/i18n'

export default function SettingsScreen() {
  const { t } = useLingui()
  const theme = useTheme()
  const styles = themeStyles(theme)
  const { data, session, syncNow, setLocale } = useMobileStore()
  const config = session.syncConfig
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)

  const exportBackup = async () => {
    setBusy(true)
    setNotice('')
    try {
      await shareClinicBackup(data)
    } catch {
      setNotice(t`Backup could not be created.`)
    } finally {
      setBusy(false)
    }
  }

  const enableReminders = async () => {
    const granted = await ensureNotificationPermission()
    if (!granted) {
      setNotice(t`Notifications are not allowed. Enable them in system Settings.`)
      return
    }
    await scheduleAppointmentReminders(
      data.appointments.map((a) => ({
        id: a.id,
        startsAt: a.startsAt,
        patientName: data.patients.find((p) => p.id === a.patientId)?.name ?? a.reason,
        reason: a.reason,
      })),
    )
    setNotice(t`Appointment reminders enabled.`)
  }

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
      <Pressable accessibilityRole="button" disabled={busy} onPress={() => void exportBackup()} style={styles.primaryButton}>
        <Text style={styles.primaryButtonText}>{busy ? t`Creating backup…` : t`Export backup`}</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        onPress={() => void enableReminders()}
        style={[styles.primaryButton, { backgroundColor: theme.card, borderWidth: 1, borderColor: theme.border }]}
      >
        <Text style={{ color: theme.text, fontSize: 16, fontWeight: '600' }}>
          <Trans>Enable appointment reminders</Trans>
        </Text>
      </Pressable>
      {notice ? <Text style={{ color: theme.muted }}>{notice}</Text> : null}
      <Pressable
        accessibilityRole="button"
        onPress={() => setLocale(i18n.locale === 'th' ? 'en' : 'th')}
        style={[styles.primaryButton, { backgroundColor: theme.card, borderWidth: 1, borderColor: theme.border }]}
      >
        <Text style={{ color: theme.text, fontSize: 16, fontWeight: '600' }}>{i18n.locale === 'th' ? 'English' : t`ไทย`}</Text>
      </Pressable>
      <Text style={{ color: theme.muted }}>
        <Trans>Changes sync with the clinic app. Photos taken here stay on this device for now.</Trans>
      </Text>
    </Screen>
  )
}
