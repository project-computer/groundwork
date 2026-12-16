import { useMemo } from 'react'
import { Text } from 'react-native'
import { apptDay } from '@groundwork/clinic-core/lib/schedule'
import { formatClinicTime, todayKey } from '@groundwork/clinic-core/lib/format'
import { EmptyState } from '../../src/components/empty-state'
import { ListRow } from '../../src/components/list-row'
import { Screen } from '../../src/components/screen'
import { useTheme } from '../../src/components/theme'
import { translate } from '../../src/lib/i18n'
import { useMobileStore } from '../../src/store/mobile-store'

/** Today board, read-only in Phase 2: today's appointments from the pulled
 * document (check-in/swipe actions are Phase 3, ADR-0041 named jobs). */
const TodayScreen = () => {
  const theme = useTheme()
  const { store, syncNow } = useMobileStore()
  const { data } = store
  const todayAppointments = useMemo(() => {
    const today = todayKey()
    return data.appointments
      .filter((appointment) => apptDay(appointment.startsAt) === today)
      .toSorted((a, b) => a.startsAt.localeCompare(b.startsAt))
  }, [data.appointments])
  const patientName = useMemo(() => new Map(data.patients.map((patient) => [patient.id, patient.name])), [data.patients])

  return (
    <Screen title={translate('Today')} refreshing={store.session.syncStatus === 'syncing'} onRefresh={() => void syncNow()}>
      <Text style={{ color: theme.mutedForeground, fontSize: 14 }}>
        {data.clinic.name || translate('This clinic')}
      </Text>
      {todayAppointments.length === 0 ? (
        <EmptyState icon="calendar-outline" title={translate('No appointments today')} message={translate('Appointments synced to this device will appear here.')} />
      ) : (
        todayAppointments.map((appointment) => (
          <ListRow
            key={appointment.id}
            title={`${formatClinicTime(appointment.startsAt)} • ${patientName.get(appointment.patientId) ?? translate('Patient')}`}
            subtitle={appointment.status.replace(/_/g, ' ')}
          />
        ))
      )}
    </Screen>
  )
}

export default TodayScreen
