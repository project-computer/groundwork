import { Screen } from '../../src/components/screen'
import { DayAppointments } from '../../src/features/appointments/day-appointments'
import { translate } from '../../src/lib/i18n'
import { useMobileStore } from '../../src/store/mobile-store'

/** Read-only selected-day list. */
const AppointmentsScreen = () => {
  const { store, syncNow } = useMobileStore()

  return (
    <Screen title={translate('Appointments')} refreshing={store.session.syncStatus === 'syncing'} onRefresh={() => void syncNow()}>
      <DayAppointments data={store.data} />
    </Screen>
  )
}

export default AppointmentsScreen
