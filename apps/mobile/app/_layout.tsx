import { useEffect, useMemo, useState } from 'react'
import { View } from 'react-native'
import { Redirect, Slot, useSegments } from 'expo-router'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { SyncBanner } from '../src/components/sync-banner'
import { activateLocale, loadLocale } from '../src/lib/i18n'
import { createMobileDeps } from '../src/platform/composition'
import { startReachabilityWatch } from '../src/platform/reachability'
import { gateRoute } from '../src/store/gate'
import { MobileStoreProvider, useMobileStore } from '../src/store/mobile-store'

/** First-run gate (ADR-0046, amending ADR-0040): not hydrated → nothing;
 * no clinic name → onboarding; named clinic → the tab app. Sync
 * enrollment is no longer an entry requirement (it returns inside
 * Settings); the enroll route file stays for that, out of this path.
 * Sync banner is app-level (all tabs + stacks). */
const Gate = () => {
  const { hydrated, store } = useMobileStore()
  const segments = useSegments()
  const route = gateRoute(hydrated, store.data.clinic.name)
  if (route === 'loading') return null
  const inOnboarding = segments[0] === 'onboarding'
  const inEnroll = segments[0] === 'enroll'
  if (route === 'onboarding' && !inOnboarding) return <Redirect href="/onboarding" />
  if (route === 'app' && (inOnboarding || inEnroll)) return <Redirect href="/(tabs)" />
  if (route === 'onboarding') return <Slot />
  return (
    <View style={{ flex: 1 }}>
      <SyncBanner status={store.session.syncStatus} dirty={store.session.syncDirty} />
      <Slot />
    </View>
  )
}

const Shell = () => {
  const deps = useMemo(() => createMobileDeps(), [])
  const [localeReady, setLocaleReady] = useState(false)

  useEffect(() => {
    const stopWatching = startReachabilityWatch()
    let alive = true
    void loadLocale(deps.tokenStore).then((locale) => {
      activateLocale(locale)
      if (alive) setLocaleReady(true)
    })
    return () => {
      alive = false
      stopWatching()
    }
  }, [deps.tokenStore])

  if (!localeReady) return null
  return (
    <MobileStoreProvider deps={deps}>
      <Gate />
    </MobileStoreProvider>
  )
}

const RootLayout = () => (
  <SafeAreaProvider>
    <Shell />
  </SafeAreaProvider>
)

export default RootLayout
