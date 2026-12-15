import type { ReactNode } from 'react'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { Redirect, Stack } from 'expo-router'
import { I18nProvider } from '@lingui/react'
import { i18n } from '../src/i18n'
import { MobileProvider, useMobileStore } from '../src/store/mobile-store'
import { Screen, BodyText } from '../src/components/ui'

// Expo Router route files are framework entrypoints: default exports are
// required by the router (tool-config exception, mirroring vite.config).

const Shell = ({ children }: { children: ReactNode }) => {
  const { hydrated, enrolled } = useMobileStore()
  if (!hydrated) {
    return (
      <Screen>
        <BodyText muted>VetCare…</BodyText>
      </Screen>
    )
  }
  if (!enrolled) return <Redirect href="/enroll" />
  return <>{children}</>
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <I18nProvider i18n={i18n}>
        <MobileProvider>
          <Shell>
            <Stack screenOptions={{ headerShown: false }}>
              <Stack.Screen name="(tabs)" />
              <Stack.Screen name="enroll" />
              <Stack.Screen name="patients/[id]" options={{ headerShown: true, title: 'Patient' }} />
            </Stack>
          </Shell>
        </MobileProvider>
      </I18nProvider>
    </GestureHandlerRootView>
  )
}
