import { useEffect, useMemo, useState } from 'react'
import { View } from 'react-native'
import { Redirect, Stack, useSegments } from 'expo-router'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { SyncBanner } from '../src/components/sync-banner'
import { SyncConflictSheet } from '../src/components/sync-conflict-sheet'
import { SaveStatus } from '../src/components/save-status'
import { activateLocale, loadLocale } from '../src/lib/i18n'
import { createMobileComposition } from '../src/platform/composition'
import { startReachabilityWatch } from '../src/platform/reachability'
import { gateRoute } from '../src/store/gate'
import { MobileStoreProvider, useMobileStore } from '../src/store/mobile-store'
import { PharmacyStoreProvider } from '../src/store/pharmacy-store'

/** First-run gate (ADR-0046, amending ADR-0040): not hydrated → nothing;
 * no clinic name → onboarding; named clinic → the tab app. Sync
 * enrollment is no longer an entry requirement (it returns inside
 * Settings, as the enroll modal route), never a wall in front of local
 * use. Sync banner is app-level (all tabs + stacks). */
const Gate = () => {
  const { hydrated, store, retrySave, resolveSync, retrySync } = useMobileStore()
  const segments = useSegments()
  // Dismissing parks this version; the banner tap reopens it.
  const [dismissedConflictVersion, setDismissedConflictVersion] = useState<number | null>(null)
  const conflict = store.session.syncConflict
  const conflictSheetVisible =
    store.session.syncStatus === 'conflict' && !!conflict && dismissedConflictVersion !== conflict.version
  const route = gateRoute(hydrated, store.data.clinic.name)
  if (route === 'loading') return null
  const inOnboarding = segments[0] === 'onboarding'
  if (route === 'onboarding' && !inOnboarding) return <Redirect href="/onboarding" />
  if (route === 'app' && inOnboarding) return <Redirect href="/(tabs)" />
  const navigation = (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="onboarding" />
      <Stack.Screen name="enroll" options={{ presentation: 'modal' }} />
      <Stack.Screen name="enroll-pharmacy" options={{ presentation: 'modal' }} />
    </Stack>
  )
  const saveStatus = <SaveStatus status={store.session.saveStatus} saveError={store.session.saveError} onRetry={retrySave} />
  if (route === 'onboarding') {
    return (
      <View style={{ flex: 1 }}>
        {saveStatus}
        {navigation}
      </View>
    )
  }
  return (
    <View style={{ flex: 1 }}>
      <SyncBanner
        status={store.session.syncStatus}
        dirty={store.session.syncDirty}
        syncedAt={store.session.syncedAt}
        onReviewConflict={conflict ? () => setDismissedConflictVersion(null) : undefined}
      />
      {saveStatus}
      {navigation}
      <SyncConflictSheet
        visible={conflictSheetVisible}
        localDocument={store.data}
        serverDocument={conflict?.document ?? null}
        onClose={() => conflict && setDismissedConflictVersion(conflict.version)}
        onResolve={(choice) => void resolveSync(choice)}
        onTryAgain={() => void retrySync()}
      />
    </View>
  )
}

const Shell = () => {
  const composition = useMemo(() => createMobileComposition(), [])
  const [localeReady, setLocaleReady] = useState(false)

  useEffect(() => {
    const stopWatching = startReachabilityWatch()
    let alive = true
    void loadLocale(composition.clinicDeps.tokenStore).then((locale) => {
      activateLocale(locale)
      if (alive) setLocaleReady(true)
    })
    return () => {
      alive = false
      stopWatching()
    }
  }, [composition.clinicDeps.tokenStore])

  if (!localeReady) return null
  return (
    <MobileStoreProvider deps={composition.clinicDeps}>
      <PharmacyStoreProvider deps={composition.pharmacyDeps}>
        <Gate />
      </PharmacyStoreProvider>
    </MobileStoreProvider>
  )
}

const RootLayout = () => (
  <SafeAreaProvider>
    <GestureHandlerRootView style={{ flex: 1 }}>
      <Shell />
    </GestureHandlerRootView>
  </SafeAreaProvider>
)

export default RootLayout
