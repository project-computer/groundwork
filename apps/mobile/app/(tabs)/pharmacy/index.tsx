import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useRouter } from 'expo-router'
import { ListRow } from '../../../src/components/list-row'
import { Screen } from '../../../src/components/screen'
import { useTheme } from '../../../src/components/theme'
import { ProductList } from '../../../src/features/pharmacy/product-list'
import { translate } from '../../../src/lib/i18n'
import { pharmacySyncStatusText, usePharmacyStore } from '../../../src/store/pharmacy-store'

const PharmacyScreen = () => {
  const theme = useTheme()
  const router = useRouter()
  const { store, enrolled, syncNow } = usePharmacyStore()
  const statusText = pharmacySyncStatusText(enrolled, store.session.syncStatus, store.session.syncDirty)
  const statusLabel = statusText.label + (statusText.unsynced ? ` • ${translate('unsynced changes')}` : '')

  return (
    <Screen title={translate('Pharmacy')} scroll={false}>
      <View style={styles.root}>
        <ListRow title={translate('Pharmacy sync')} subtitle={statusLabel} testID="pharmacy-sync-status" />
        {enrolled ? (
          <Text style={[styles.body, { color: theme.mutedForeground }]} testID="pharmacy-sync-note">
            {store.session.syncStatus === 'synced'
              ? translate('Stock and sales sync with the pharmacy server. Settle-only-when-synced applies once shared.')
              : translate('Changes stay on this device and sync when the pharmacy server is reachable.')}
          </Text>
        ) : (
          <>
            <Text style={[styles.body, { color: theme.mutedForeground }]} testID="pharmacy-sync-note">
              {translate('Pharmacy sync is not set up on this device yet. Enroll the pharmacy to share stock and sales with the pharmacy server.')}
            </Text>
            <Pressable
              testID="pharmacy-setup-sync"
              accessibilityRole="button"
              onPress={() => router.push('/enroll-pharmacy')}
              style={[styles.button, { backgroundColor: theme.primary }]}
            >
              <Text style={[styles.buttonLabel, { color: theme.primaryForeground }]}>{translate('Set up pharmacy sync')}</Text>
            </Pressable>
          </>
        )}
        <ProductList
          data={store.data}
          onOpenProduct={(id) => router.push(`/(tabs)/pharmacy/${id}`)}
          refreshing={store.session.syncStatus === 'syncing'}
          onRefresh={() => void syncNow()}
        />
      </View>
    </Screen>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, gap: 12 },
  body: { fontSize: 14, lineHeight: 20 },
  button: { minHeight: 52, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  buttonLabel: { fontSize: 16, fontWeight: '700' },
})

export default PharmacyScreen
