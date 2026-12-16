import { useState } from 'react'
import { Pressable, StyleSheet, Text } from 'react-native'
import { ListRow } from '../../src/components/list-row'
import { Screen } from '../../src/components/screen'
import { SegmentedControl } from '../../src/components/segmented-control'
import { useTheme } from '../../src/components/theme'
import { activateLocale, currentLocale, saveLocale, translate, type MobileLocale } from '../../src/lib/i18n'
import { useMobileStore } from '../../src/store/mobile-store'

/** Settings (ADR-0040): sync status/device, pull on demand, EN/TH toggle
 * (device-local, persisted — T2.6). */
const SettingsScreen = () => {
  const theme = useTheme()
  const { store, config, deviceId, syncNow, tokenStore } = useMobileStore()
  const [locale, setLocale] = useState<MobileLocale>(currentLocale())
  const [syncing, setSyncing] = useState(false)

  const changeLocale = (next: MobileLocale): void => {
    setLocale(next)
    activateLocale(next)
    void saveLocale(tokenStore, next)
  }

  const runSync = async (): Promise<void> => {
    setSyncing(true)
    await syncNow()
    setSyncing(false)
  }

  return (
    <Screen title={translate('Settings')}>
      <ListRow title={translate('Clinic')} subtitle={store.data.clinic.name || translate('Not set up yet')} />
      <ListRow title={translate('Server')} subtitle={config?.url ?? '—'} />
      <ListRow title={translate('Device name')} subtitle={config?.deviceName ?? '—'} />
      <ListRow title={translate('Device ID')} subtitle={deviceId ? deviceId.slice(0, 8) : '—'} />
      <ListRow title={translate('Sync status')} subtitle={`${store.session.syncStatus}${store.session.syncDirty ? ' • unsynced changes' : ''}`} />
      <Pressable
        testID="settings-sync-now"
        accessibilityRole="button"
        disabled={syncing}
        onPress={() => void runSync()}
        style={[styles.button, { backgroundColor: theme.primary, opacity: syncing ? 0.6 : 1 }]}
      >
        <Text style={[styles.buttonLabel, { color: theme.primaryForeground }]}>{syncing ? translate('Syncing…') : translate('Sync now')}</Text>
      </Pressable>
      <Text style={[styles.label, { color: theme.mutedForeground }]}>{translate('Language')}</Text>
      <SegmentedControl
        testID="settings-locale"
        options={[
          { label: 'English', value: 'en' },
          { label: 'ไทย', value: 'th' },
        ]}
        value={locale}
        onChange={changeLocale}
      />
    </Screen>
  )
}

const styles = StyleSheet.create({
  button: { minHeight: 52, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  buttonLabel: { fontSize: 16, fontWeight: '700' },
  label: { fontSize: 13, fontWeight: '600' },
})

export default SettingsScreen
