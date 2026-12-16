import { Pressable, StyleSheet, Text } from 'react-native'
import { useRouter } from 'expo-router'
import { Screen } from '../../src/components/screen'
import { useTheme } from '../../src/components/theme'
import { DayBoard } from '../../src/features/appointments/day-board'
import { useAppointmentActions } from '../../src/features/appointments/today-actions'
import { translate } from '../../src/lib/i18n'
import { useMobileStore } from '../../src/store/mobile-store'

const TodayScreen = () => {
  const theme = useTheme()
  const router = useRouter()
  const { store, syncNow } = useMobileStore()
  const { data } = store
  const actionHandlers = useAppointmentActions({
    onOpenVisit: (patientId, visitId) => router.push(`/(tabs)/patients/${patientId}/visits/${visitId}`),
  })

  return (
    <Screen title={translate('Today')} refreshing={store.session.syncStatus === 'syncing'} onRefresh={() => void syncNow()}>
      <Text style={{ color: theme.mutedForeground, fontSize: 14 }}>
        {data.clinic.name || translate('This clinic')}
      </Text>
      <Pressable
        testID="book-appointment-open-today"
        accessibilityRole="button"
        onPress={() => router.push('/(tabs)/appointments/new')}
        style={[styles.bookButton, { backgroundColor: theme.primary }]}
      >
        <Text style={[styles.bookLabel, { color: theme.primaryForeground }]}>{translate('Book appointment')}</Text>
      </Pressable>
      <DayBoard data={data} onOpenAppointment={(id) => router.push(`/(tabs)/appointments/${id}`)} actionHandlers={actionHandlers} />
    </Screen>
  )
}

const styles = StyleSheet.create({
  bookButton: { minHeight: 52, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  bookLabel: { fontSize: 16, fontWeight: '600' },
})

export default TodayScreen
