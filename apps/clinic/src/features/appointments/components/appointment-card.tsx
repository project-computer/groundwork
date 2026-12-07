import { useState, type DragEvent } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { CheckCircleIcon } from '@solar-icons/react/linear/check-circle'
import { StethoscopeIcon } from '@solar-icons/react/linear/stethoscope'
import { UserCrossIcon } from '@solar-icons/react/linear/user-cross'
import { Pill } from '@/shared/ui/patterns/fields'
import { Modal } from '@/shared/ui/patterns/modal'
import { useClinic } from '@/app/store/store'
import { formatTime, statusLabel, statusTone } from '@/shared/lib/format'
import type { Appointment, Patient } from '@/shared/domain/types'

/**
 * Day-view appointment card (2026-10-30 plan, phase C): status chip plus the
 * check-in / start / reschedule / no-show / cancel actions, extracted verbatim
 * from the ScheduleView body. The week grid keeps its own compact button.
 * Start opens the clinical encounter — the reducer lands the clinic there.
 */
export const AppointmentCard = ({
  appointment: a,
  patient,
  draggable,
  dragging,
  onReschedule,
  onDragStart,
  onDragEnd,
}: {
  appointment: Appointment
  patient: Patient | undefined
  draggable: boolean
  dragging: boolean
  onReschedule: (appointmentId: string) => void
  onDragStart: (e: DragEvent, id: string) => void
  onDragEnd: () => void
}) => {
  const { t } = useLingui()
  const { dispatch } = useClinic()
  const [ending, setEnding] = useState<'no_show' | 'cancelled' | null>(null)
  return (
    <div
      className={`cal-appt status-${a.status}${dragging ? ' dragging' : ''}`}
      draggable={draggable}
      onDragStart={(e) => onDragStart(e, a.id)}
      onDragEnd={onDragEnd}
      title={draggable ? t`Drag to another hour to reschedule` : undefined}
    >
      <div className="appointment-main">
        <strong>
          {patient?.name ?? <Trans>Unknown</Trans>} <span className="cal-time-chip">{formatTime(a.startsAt)} · <Trans>{a.durationMin}min</Trans></span>
        </strong>
        <span>
          {a.reason} · {a.vetName || <Trans>Unassigned</Trans>}
        </span>
      </div>
      <Pill tone={statusTone(a.status)} dot>
        {statusLabel(a.status)}
      </Pill>
      <div className="cal-actions">
        {a.status === 'booked' && (
          <button className="small-button" onClick={() => dispatch({ type: 'setAppointmentStatus', id: a.id, status: 'checked_in' })}>
            <Trans>Check in</Trans>
          </button>
        )}
        {(a.status === 'booked' || a.status === 'checked_in') && (
          <button className="small-button" data-testid="start-visit-appt" onClick={() => dispatch({ type: 'startEncounter', appointmentId: a.id })}>
            <StethoscopeIcon size={13} /> <Trans>Start</Trans>
          </button>
        )}
        {a.status === 'in_consult' && (
          <button className="small-button" data-testid="complete-appt" onClick={() => dispatch({ type: 'setAppointmentStatus', id: a.id, status: 'completed' })}>
            <CheckCircleIcon size={13} /> <Trans>Complete</Trans>
          </button>
        )}
        {a.status === 'booked' && (
          <>
            <button className="text-button" onClick={() => onReschedule(a.id)}>
              <Trans>Reschedule</Trans>
            </button>
            <button className="text-button" onClick={() => setEnding('no_show')} title={t`Mark no-show`}>
              <UserCrossIcon size={13} /> <Trans>No-show</Trans>
            </button>
            <button className="text-button" onClick={() => setEnding('cancelled')}>
              <Trans>Cancel</Trans>
            </button>
          </>
        )}
      </div>
      {ending && (
        <Modal
          label={ending === 'no_show' ? t`Mark no-show` : t`Cancel appointment`}
          title={ending === 'no_show' ? <Trans>Mark as no-show?</Trans> : <Trans>Cancel this appointment?</Trans>}
          subtitle={<Trans>It leaves today’s queue. The patient’s record stays untouched.</Trans>}
          onClose={() => setEnding(null)}
        >
          <div className="panel-footer">
            <button type="button" className="button secondary" onClick={() => setEnding(null)}>
              <Trans>Keep appointment</Trans>
            </button>
            <button
              type="button"
              className="button destructive"
              data-testid="confirm-appt-end"
              onClick={() => {
                dispatch({ type: 'setAppointmentStatus', id: a.id, status: ending })
                setEnding(null)
              }}
            >
              {ending === 'no_show' ? <Trans>Mark no-show</Trans> : <Trans>Cancel appointment</Trans>}
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
}
