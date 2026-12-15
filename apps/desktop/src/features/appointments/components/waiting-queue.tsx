import { useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { Login2Icon } from '@solar-icons/react/linear/login-2'
import { StethoscopeIcon } from '@solar-icons/react/linear/stethoscope'
import { Panel, Pill } from '@/shared/ui/patterns/fields'
import { useClinic } from '@/app/store/store'
import { formatClinicTime, initials } from '@/shared/lib/format'
import type { Appointment } from '@/shared/domain/types'
import { WalkInForm } from './walk-in-form'
import { Button } from '@/shared/ui/button'

/**
 * Waiting queue side panel (2026-10-30 plan, phase C): checked-in patients
 * plus the walk-in entry, extracted from the ScheduleView body. Owns the
 * walk-in open/closed toggle and the `walkIn` dispatch.
 */
export const WaitingQueue = ({ waiting, onReschedule }: { waiting: Appointment[]; onReschedule: (appointmentId: string) => void }) => {
  const { t } = useLingui()
  const { data, dispatch } = useClinic()
  const [walkInOpen, setWalkInOpen] = useState(false)
  const [ending, setEnding] = useState<{ id: string; status: 'no_show' | 'cancelled' } | null>(null)

  const endAppointment = (id: string, status: 'no_show' | 'cancelled') => {
    dispatch({ type: 'setAppointmentStatus', id, status })
    setEnding(null)
  }

  const submitWalkIn = (patientId: string, reason: string) => {
    if (!patientId) return
    dispatch({ type: 'walkIn', patientId, reason })
  }

  return (
    <Panel
      title={t`Waiting queue`}
      description={t`Checked-in patients waiting for the vet`}
      action={waiting.length > 0 ? <Pill tone="warn" dot>{waiting.length}</Pill> : undefined}
    >
      <div className="appointment-list">
        {waiting.length === 0 && <p className="empty-state"><Trans>No one waiting right now.</Trans></p>}
        {waiting.map((a) => {
          const patient = data.patients.find((p) => p.id === a.patientId)
          return (
            <div className="appointment-row" key={a.id}>
              <div className="patient-mini" aria-hidden>
                {patient ? initials(patient.name) : '?'}
              </div>
              <div className="appointment-main">
                <strong>{patient?.name}</strong>
                <span><Trans>Since {formatClinicTime(a.startsAt)}</Trans></span>
                {/* The same exits a booked appointment has (BUG-15): a
                    checked-in patient who leaves can be cancelled, marked
                    no-show or rescheduled instead of sitting in the queue. */}
                {ending?.id === a.id ? (
                  <span role="alertdialog" aria-label={ending.status === 'no_show' ? t`Mark no-show` : t`Cancel appointment`}>
                    <strong>{ending.status === 'no_show' ? <Trans>Mark as no-show?</Trans> : <Trans>Cancel this appointment?</Trans>}</strong>{' '}
                    <button type="button" className="text-button" onClick={() => setEnding(null)}>
                      <Trans>Keep appointment</Trans>
                    </button>{' '}
                    <button type="button" className="text-button" data-testid="waiting-confirm-end" onClick={() => endAppointment(a.id, ending.status)}>
                      {ending.status === 'no_show' ? <Trans>Mark no-show</Trans> : <Trans>Cancel appointment</Trans>}
                    </button>
                  </span>
                ) : (
                  a.status === 'checked_in' && (
                    <span>
                      <button type="button" className="text-button" onClick={() => onReschedule(a.id)}>
                        <Trans>Reschedule</Trans>
                      </button>{' '}
                      <button type="button" className="text-button" onClick={() => setEnding({ id: a.id, status: 'no_show' })}>
                        <Trans>No-show</Trans>
                      </button>{' '}
                      <button type="button" className="text-button" onClick={() => setEnding({ id: a.id, status: 'cancelled' })}>
                        <Trans>Cancel</Trans>
                      </button>
                    </span>
                  )
                )}
              </div>
              <button type="button" className="small-button" onClick={() => dispatch({ type: 'startEncounter', appointmentId: a.id })}>
                <StethoscopeIcon size={13} aria-hidden /> <Trans>Start</Trans>
              </button>
            </div>
          )
        })}
      </div>
      <div className="panel-footer">
        {walkInOpen ? (
          <WalkInForm patients={data.patients} onCancel={() => setWalkInOpen(false)} onSubmit={submitWalkIn} />
        ) : (
          <Button variant="outline" onClick={() => setWalkInOpen(true)}>
            <Login2Icon size={16} /> <Trans>Add walk-in</Trans>
          </Button>
        )}
      </div>
    </Panel>
  )
}
