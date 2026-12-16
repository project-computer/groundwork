import { useMemo } from 'react'
import { apptDay } from '@groundwork/clinic-core/lib/schedule'
import { formatClinicTime } from '@groundwork/clinic-core/lib/format'
import { EmptyState } from '../../src/components/empty-state'
import { ListRow } from '../../src/components/list-row'
import { Screen } from '../../src/components/screen'
import { translate } from '../../src/lib/i18n'
import { useMobileStore } from '../../src/store/mobile-store'

/** Appointments list, read-only in Phase 2 (booking/check-in are Phase 3). */
const AppointmentsScreen = () => {
  const { store, syncNow } = useMobileStore()
  const { data } = store
  const appointments = useMemo(
    () => [...data.appointments].toSorted((a, b) => a.startsAt.localeCompare(b.startsAt)),
    [data.appointments],
  )
  const patientName = useMemo(() => new Map(data.patients.map((patient) => [patient.id, patient.name])), [data.patients])

  return (
    <Screen title={translate('Appointments')} refreshing={store.session.syncStatus === 'syncing'} onRefresh={() => void syncNow()}>
      {appointments.length === 0 ? (
        <EmptyState icon="calendar-outline" title={translate('No appointments')} message={translate('Appointments synced to this device will appear here.')} />
      ) : (
        appointments.map((appointment) => (
          <ListRow
            key={appointment.id}
            title={`${apptDay(appointment.startsAt)} • ${formatClinicTime(appointment.startsAt)}`}
            subtitle={`${patientName.get(appointment.patientId) ?? translate('Patient')} • ${appointment.status.replace(/_/g, ' ')}`}
          />
        ))
      )}
    </Screen>
  )
}

export default AppointmentsScreen
