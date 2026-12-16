import { useState } from 'react'
import { Pressable, StyleSheet, Text } from 'react-native'
import { useRouter } from 'expo-router'
import type { SyncStatus } from '@groundwork/clinic-core'
import { BackupPanel } from '../../src/features/settings/backup-panel'
import { ImportSection } from '../../src/features/settings/import-section'
import { Field } from '../../src/components/field'
import { ListRow } from '../../src/components/list-row'
import { Screen } from '../../src/components/screen'
import { SegmentedControl } from '../../src/components/segmented-control'
import { useTheme } from '../../src/components/theme'
import { activateLocale, currentLocale, saveLocale, translate, type MobileLocale } from '../../src/lib/i18n'
import { useMobileStore } from '../../src/store/mobile-store'
import { pharmacySyncStatusText, usePharmacyStore } from '../../src/store/pharmacy-store'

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

const formatSyncedAt = (iso: string): string =>
  new Date(iso).toLocaleString(currentLocale() === 'th' ? 'th-TH' : 'en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })

/** Settings (ADR-0040/0046): clinic-name edit (the thin end-to-end
 * persistence path, R-2 — `clinicUpdate` through the reducer, debounced
 * save, honest save status in _layout), the Sync section (status, server,
 * this device, last synced, turn off), and the EN/TH toggle (device-local,
 * persisted). Enrollment is optional — "Set up sync" opens the enroll
 * route as a modal; the same action re-enrolls a revoked device. */
const SettingsScreen = () => {
  const theme = useTheme()
  const router = useRouter()
  const { store, dispatch, config, deviceId, syncNow, turnOffSync, tokenStore } = useMobileStore()
  const pharmacy = usePharmacyStore()
  const [locale, setLocale] = useState<MobileLocale>(currentLocale())
  const [syncing, setSyncing] = useState(false)
  const { syncStatus, syncDirty, syncError, syncedAt } = store.session
  const revoked = syncStatus === 'revoked'
  const persistedName = store.data.clinic.name
  const [clinicName, setClinicName] = useState(persistedName)
  const [nameError, setNameError] = useState<string | null>(null)
  const [lastPersistedName, setLastPersistedName] = useState(persistedName)

  // Keep the field in step with the persisted clinic (hydration, sync pull);
  // typing alone never touches the store, so this cannot clobber an edit.
  if (persistedName !== lastPersistedName) {
    setLastPersistedName(persistedName)
    setClinicName(persistedName)
  }

  const saveClinicName = (): void => {
    const name = clinicName.trim()
    if (!name) {
      setNameError(translate('Give the clinic a name.'))
      return
    }
    setNameError(null)
    if (name === store.data.clinic.name) return
    dispatch({ type: 'clinicUpdate', patch: { name } })
  }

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

  const openSetup = (): void => router.push('/enroll')
  const statusLabel = config ? STATUS_LABEL[syncStatus]() + (syncDirty && syncStatus !== 'synced' ? ` • ${translate('unsynced changes')}` : '') : translate('Sync is off')
  const pharmacyStatusText = pharmacySyncStatusText(pharmacy.enrolled, pharmacy.store.session.syncStatus, pharmacy.store.session.syncDirty)
  const pharmacyStatusLabel =
    translate(pharmacyStatusText.label) + (pharmacyStatusText.unsynced ? ` • ${translate('unsynced changes')}` : '')

  return (
    <Screen title={translate('Settings')}>
      <Field label={translate('Clinic name')} value={clinicName} onChangeText={setClinicName} testID="settings-clinic-name" />
      {nameError ? (
        <Text style={[styles.error, { color: theme.destructive }]} accessibilityRole="alert" testID="settings-clinic-error">
          {nameError}
        </Text>
      ) : null}
      <Pressable
        testID="settings-save-clinic-name"
        accessibilityRole="button"
        onPress={saveClinicName}
        style={[styles.button, { backgroundColor: theme.primary }]}
      >
        <Text style={[styles.buttonLabel, { color: theme.primaryForeground }]}>{translate('Save clinic name')}</Text>
      </Pressable>
      <Text style={[styles.section, { color: theme.mutedForeground }]} accessibilityRole="header">
        {translate('Sync')}
      </Text>
      <ListRow title={translate('Clinic sync')} subtitle={statusLabel} />
      {config ? (
        <>
          <ListRow title={translate('Server')} subtitle={config.url} />
          <ListRow title={translate('Device name')} subtitle={config.deviceName} />
          <ListRow title={translate('Device ID')} subtitle={deviceId ? deviceId.slice(0, 8) : '—'} />
          <ListRow title={translate('Last synced')} subtitle={syncedAt ? formatSyncedAt(syncedAt) : '—'} />
          {revoked ? (
            <>
              <Text style={[styles.body, { color: theme.destructive }]} accessibilityRole="alert" testID="settings-sync-revoked">
                {translate('This device was revoked by an administrator. Its records stay on this device, but it can no longer sync.')}
              </Text>
              <Text style={[styles.body, { color: theme.mutedForeground }]}>
                {translate('Ask an administrator to restore this device, then set up sync again.')}
              </Text>
            </>
          ) : syncStatus === 'conflict' ? (
            <Text style={[styles.body, { color: theme.destructive }]} accessibilityRole="alert" testID="settings-sync-conflict">
              {translate('Another device changed the data. Choose which copy to keep in the banner at the top of the page.')}
            </Text>
          ) : syncStatus === 'offline' ? (
            <Text style={[styles.body, { color: theme.mutedForeground }]} testID="settings-sync-offline">
              {syncError ?? translate('This device is offline. Changes are kept here and sent when the connection returns.')}
            </Text>
          ) : syncStatus === 'failed' ? (
            <>
              <Text style={[styles.body, { color: theme.destructive }]} accessibilityRole="alert" testID="settings-sync-failed">
                {syncError ?? translate('The server could not be reached. Changes are kept on this device and retried.')}
              </Text>
              {syncError ? (
                <Text style={[styles.body, { color: theme.mutedForeground }]}>{translate('Fix the problem above, then tap Sync now to try again.')}</Text>
              ) : null}
            </>
          ) : null}
          <Pressable
            testID="settings-sync-now"
            accessibilityRole="button"
            disabled={syncing || revoked || syncStatus === 'conflict'}
            onPress={() => void runSync()}
            style={[styles.button, { backgroundColor: theme.primary, opacity: syncing || revoked || syncStatus === 'conflict' ? 0.6 : 1 }]}
          >
            <Text style={[styles.buttonLabel, { color: theme.primaryForeground }]}>{syncing ? translate('Syncing…') : translate('Sync now')}</Text>
          </Pressable>
          {revoked ? (
            <Pressable
              testID="settings-setup-sync-again"
              accessibilityRole="button"
              onPress={openSetup}
              style={[styles.outlineButton, { borderColor: theme.border }]}
            >
              <Text style={[styles.outlineLabel, { color: theme.primary }]}>{translate('Set up sync again')}</Text>
            </Pressable>
          ) : null}
          <Pressable testID="settings-sync-off" accessibilityRole="button" onPress={() => void turnOffSync()} style={[styles.outlineButton, { borderColor: theme.border }]}>
            <Text style={[styles.outlineLabel, { color: theme.destructive }]}>{translate('Turn off sync')}</Text>
          </Pressable>
          <Text style={[styles.body, { color: theme.mutedForeground }]}>{translate('Turning sync off keeps every record on this device.')}</Text>
        </>
      ) : (
        <>
          <Pressable
            testID="settings-setup-sync"
            accessibilityRole="button"
            onPress={openSetup}
            style={[styles.button, { backgroundColor: theme.primary }]}
          >
            <Text style={[styles.buttonLabel, { color: theme.primaryForeground }]}>{translate('Set up sync')}</Text>
          </Pressable>
          <Text style={[styles.body, { color: theme.mutedForeground }]}>{translate("Sync is optional. Set it up to share this clinic's records with other devices.")}</Text>
        </>
      )}
      <ListRow title={translate('Pharmacy sync')} subtitle={pharmacyStatusLabel} testID="settings-pharmacy-sync-status" />
      {pharmacy.enrolled ? null : (
        <Pressable
          testID="settings-setup-pharmacy-sync"
          accessibilityRole="button"
          onPress={() => router.push('/enroll-pharmacy')}
          style={[styles.outlineButton, { borderColor: theme.border }]}
        >
          <Text style={[styles.outlineLabel, { color: theme.primary }]}>{translate('Set up pharmacy sync')}</Text>
        </Pressable>
      )}
      <Text style={[styles.section, { color: theme.mutedForeground }]} accessibilityRole="header">
        {translate('Import records')}
      </Text>
      <ImportSection />
      <BackupPanel />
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
  section: { fontSize: 13, fontWeight: '700', textTransform: 'uppercase' },
  body: { fontSize: 14, lineHeight: 20 },
  button: { minHeight: 52, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  buttonLabel: { fontSize: 16, fontWeight: '700' },
  outlineButton: { minHeight: 52, borderRadius: 12, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  outlineLabel: { fontSize: 16, fontWeight: '700' },
  label: { fontSize: 13, fontWeight: '600' },
  error: { fontSize: 14, fontWeight: '600' },
})

export default SettingsScreen
