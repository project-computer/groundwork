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
        <View style={styles.actions}>
          <Pressable testID="pharmacy-add-product" accessibilityRole="button" onPress={() => router.push('/(tabs)/pharmacy/new')} style={[styles.actionButton, { backgroundColor: theme.primary }]}>
            <Text style={[styles.actionLabel, { color: theme.primaryForeground }]}>{translate('Add product')}</Text>
          </Pressable>
          <Pressable testID="pharmacy-suppliers" accessibilityRole="button" onPress={() => router.push('/(tabs)/pharmacy/suppliers')} style={[styles.actionButton, styles.actionOutline, { borderColor: theme.border }]}>
            <Text style={[styles.actionLabel, { color: theme.primary }]}>{translate('Suppliers')}</Text>
          </Pressable>
        </View>
        <View style={styles.actions}>
          <Pressable testID="pharmacy-receive-stock" accessibilityRole="button" onPress={() => router.push('/(tabs)/pharmacy/receive-stock')} style={[styles.actionButton, styles.actionOutline, { borderColor: theme.border }]}>
            <Text style={[styles.actionLabel, { color: theme.primary }]}>{translate('Receive stock')}</Text>
          </Pressable>
          <Pressable testID="pharmacy-adjust-stock" accessibilityRole="button" onPress={() => router.push('/(tabs)/pharmacy/adjust-stock')} style={[styles.actionButton, styles.actionOutline, { borderColor: theme.border }]}>
            <Text style={[styles.actionLabel, { color: theme.primary }]}>{translate('Adjust stock')}</Text>
          </Pressable>
        </View>
        <View style={styles.actions}>
          <Pressable testID="pharmacy-pos" accessibilityRole="button" onPress={() => router.push('/(tabs)/pharmacy/pos')} style={[styles.actionButton, styles.actionOutline, { borderColor: theme.border }]}>
            <Text style={[styles.actionLabel, { color: theme.primary }]}>{translate('Point of sale')}</Text>
          </Pressable>
          <Pressable testID="pharmacy-prescriptions" accessibilityRole="button" onPress={() => router.push('/(tabs)/pharmacy/prescriptions')} style={[styles.actionButton, styles.actionOutline, { borderColor: theme.border }]}>
            <Text style={[styles.actionLabel, { color: theme.primary }]}>{translate('Prescriptions')}</Text>
          </Pressable>
          <Pressable testID="pharmacy-reports" accessibilityRole="button" onPress={() => router.push('/(tabs)/pharmacy/reports')} style={[styles.actionButton, styles.actionOutline, { borderColor: theme.border }]}>
            <Text style={[styles.actionLabel, { color: theme.primary }]}>{translate('Reports')}</Text>
          </Pressable>
        </View>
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
  actions: { flexDirection: 'row', gap: 8 },
  actionButton: { flex: 1, minHeight: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  actionOutline: { borderWidth: 1 },
  actionLabel: { fontSize: 15, fontWeight: '600' },
})

export default PharmacyScreen
