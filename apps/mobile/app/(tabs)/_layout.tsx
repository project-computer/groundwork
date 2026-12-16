import { Ionicons } from '@expo/vector-icons'
import { Tabs } from 'expo-router'
import { useTheme } from '../../src/components/theme'
import { translate } from '../../src/lib/i18n'

/** Bottom tabs (ADR-0040): Today / Patients / Appointments / Pharmacy /
 * Settings. Visits live under Patient → profile (stack), not a tab. */
const makeTabIcon = (name: keyof typeof Ionicons.glyphMap) => {
  const TabIcon = ({ focused, size }: { focused: boolean; size: number }) => {
    const theme = useTheme()
    return <Ionicons name={name} color={focused ? theme.primary : theme.mutedForeground} size={size} />
  }
  return TabIcon
}

const TodayIcon = makeTabIcon('home-outline')
const PatientsIcon = makeTabIcon('people-outline')
const AppointmentsIcon = makeTabIcon('calendar-outline')
const PharmacyIcon = makeTabIcon('medkit-outline')
const SettingsIcon = makeTabIcon('settings-outline')

const TabsLayout = () => {
  const theme = useTheme()
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: theme.primary,
        tabBarInactiveTintColor: theme.mutedForeground,
        tabBarStyle: { backgroundColor: theme.background },
      }}
    >
      <Tabs.Screen name="index" options={{ title: translate('Today'), tabBarIcon: TodayIcon }} />
      <Tabs.Screen name="patients" options={{ title: translate('Patients'), tabBarIcon: PatientsIcon }} />
      <Tabs.Screen name="appointments" options={{ title: translate('Appointments'), tabBarIcon: AppointmentsIcon }} />
      <Tabs.Screen name="pharmacy" options={{ title: translate('Pharmacy'), tabBarIcon: PharmacyIcon }} />
      <Tabs.Screen name="settings" options={{ title: translate('Settings'), tabBarIcon: SettingsIcon }} />
    </Tabs>
  )
}

export default TabsLayout
