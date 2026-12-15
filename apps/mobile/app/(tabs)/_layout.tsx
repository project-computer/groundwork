import { Tabs } from 'expo-router'
import { useLingui } from '@lingui/react/macro'

export default function TabsLayout() {
  const { t } = useLingui()
  return (
    <Tabs screenOptions={{ headerShown: true }}>
      <Tabs.Screen name="index" options={{ title: t`Today` }} />
      <Tabs.Screen name="patients" options={{ title: t`Patients` }} />
      <Tabs.Screen name="appointments" options={{ title: t`Appointments` }} />
      <Tabs.Screen name="pharmacy" options={{ title: t`Pharmacy` }} />
      <Tabs.Screen name="settings" options={{ title: t`Settings` }} />
    </Tabs>
  )
}
