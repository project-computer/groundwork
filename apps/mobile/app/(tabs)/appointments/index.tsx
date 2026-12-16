import { Pressable, StyleSheet, Text } from 'react-native'
import { useRouter } from 'expo-router'
import { Screen } from '../../../src/components/screen'
import { useTheme } from '../../../src/components/theme'
import { DayAppointments } from '../../../src/features/appointments/day-appointments'
import { translate } from '../../../src/lib/i18n'
import { useMobileStore } from '../../../src/store/mobile-store'

const AppointmentsScreen = () => {
  const theme = useTheme()
  const router = useRouter()
  const { store, syncNow } = useMobileStore()
  return (
    <Screen title={translate('Appointments')} refreshing={store.session.syncStatus === 'syncing'} onRefresh={() => void syncNow()}>
      <Pressable
        testID="book-appointment-open"
        accessibilityRole="button"
        onPress={() => router.push('/(tabs)/appointments/new')}
        style={[styles.bookButton, { backgroundColor: theme.primary }]}
      >
        <Text style={[styles.bookLabel, { color: theme.primaryForeground }]}>{translate('Book appointment')}</Text>
      </Pressable>
      <DayAppointments data={store.data} onOpenAppointment={(id) => router.push(`/(tabs)/appointments/${id}`)} onBookAppointment={(day) => router.push(`/(tabs)/appointments/new?date=${day}`)} />
    </Screen>
  )
}

const styles = StyleSheet.create({
  bookButton: { minHeight: 52, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  bookLabel: { fontSize: 16, fontWeight: '600' },
})

export default AppointmentsScreen
