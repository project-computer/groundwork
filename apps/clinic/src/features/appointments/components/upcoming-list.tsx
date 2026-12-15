import { Trans, useLingui } from '@lingui/react/macro'
import { Panel } from '@/shared/ui/patterns/fields'
import { useClinic } from '@/app/store/store'
import { formatClinicDate, formatClinicTime, initials } from '@/shared/lib/format'
import type { Appointment } from '@/shared/domain/types'

/**
 * Upcoming side panel (2026-10-30 plan, phase C): the next booked
 * appointments after the selected day, extracted from the ScheduleView body.
 */
export const UpcomingList = ({ upcoming, onReschedule }: { upcoming: Appointment[]; onReschedule: (appointmentId: string) => void }) => {
  const { t } = useLingui()
  const { data } = useClinic()
  return (
    <Panel title={t`Upcoming`} description={t`Next booked appointments after this day`}>
      <div className="appointment-list">
        {upcoming.length === 0 && <p className="empty-state"><Trans>Nothing booked ahead.</Trans></p>}
        {upcoming.map((a) => {
          const patient = data.patients.find((p) => p.id === a.patientId)
          return (
            <div className="appointment-row" key={a.id}>
              <div className="patient-mini" aria-hidden>
                {patient ? initials(patient.name) : '?'}
              </div>
              <div className="appointment-main">
                <strong>{patient?.name}</strong>
                <span>
                  <time dateTime={a.startsAt}>
                    {formatClinicDate(a.startsAt)} · {formatClinicTime(a.startsAt)}
                  </time>{' '}
                  · {a.reason}
                </span>
              </div>
              <button type="button" className="text-button" onClick={() => onReschedule(a.id)}>
                <Trans>Reschedule</Trans>
              </button>
            </div>
          )
        })}
      </div>
    </Panel>
  )
}
