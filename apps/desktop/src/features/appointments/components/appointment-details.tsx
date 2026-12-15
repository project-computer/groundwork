import { useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { CheckCircleIcon } from '@solar-icons/react/linear/check-circle'
import { CloseIcon } from '@solar-icons/react/linear/close'
import { PenIcon } from '@solar-icons/react/linear/pen'
import { StethoscopeIcon } from '@solar-icons/react/linear/stethoscope'
import { UserCrossIcon } from '@solar-icons/react/linear/user-cross'
import { Pill } from '@/shared/ui/patterns/fields'
import { useClinic } from '@/app/store/store'
import { formatClinicTime, formatClinicDate, statusLabel, statusTone } from '@/shared/lib/format'
import { minutesIntoDay, minutesLabel } from '@/shared/lib/schedule'
import type { Appointment, Owner, Patient } from '@/shared/domain/types'
import { Button } from '@/shared/ui/button'
import { Popover, type AnchorPoint } from './popover'

/**
 * Google-Calendar-style appointment popover: click a block to see its details
 * and run the lifecycle actions in place (check in, start the encounter,
 * complete, reschedule, no-show, cancel). Replaces the old inline day card.
 */
export const AppointmentDetails = ({
  appointment: a,
  patient,
  owner,
  anchor,
  onClose,
  onReschedule,
}: {
  appointment: Appointment
  patient?: Patient
  owner?: Owner
  anchor: AnchorPoint
  onClose: () => void
  onReschedule: (appointmentId: string) => void
}) => {
  const { t } = useLingui()
  const { dispatch } = useClinic()
  const [ending, setEnding] = useState<'no_show' | 'cancelled' | null>(null)
  const startMin = minutesIntoDay(a.startsAt)

  const setStatus = (status: Appointment['status']) => {
    dispatch({ type: 'setAppointmentStatus', id: a.id, status })
    if (status === 'no_show' || status === 'cancelled') setEnding(null)
  }

  return (
    <Popover anchor={anchor} label={t`Appointment details`} onClose={onClose} className="appointment-details">
      <header className="cal-popover-head">
        <div className="appointment-details-title">
          <strong>{patient?.name ?? t`Unknown`}</strong>
          <Pill tone={statusTone(a.status)} dot>
            {statusLabel(a.status)}
          </Pill>
        </div>
        <button type="button" className="icon-button" onClick={onClose} aria-label={t`Close appointment details`}>
          <CloseIcon size={15} aria-hidden />
        </button>
      </header>
      <dl className="appointment-facts">
        <div>
          <dt>{t`When`}</dt>
          <dd>
            {formatClinicDate(a.startsAt)} · {formatClinicTime(a.startsAt)} – {minutesLabel(Math.min(24 * 60 - 1, startMin + a.durationMin))} ·{' '}
            <Trans>{a.durationMin} min</Trans>
          </dd>
        </div>
        <div>
          <dt>{t`Reason`}</dt>
          <dd>{a.reason}</dd>
        </div>
        <div>
          <dt>{t`Veterinarian`}</dt>
          <dd>{a.vetName || <Trans>Unassigned</Trans>}</dd>
        </div>
        {owner && (
          <div>
            <dt>{t`Owner`}</dt>
            <dd>
              {owner.name}
              {owner.phone ? ` · ${owner.phone}` : ''}
            </dd>
          </div>
        )}
      </dl>

      {ending ? (
        <div className="popover-confirm" role="alertdialog" aria-label={ending === 'no_show' ? t`Mark no-show` : t`Cancel appointment`}>
          <strong>{ending === 'no_show' ? <Trans>Mark as no-show?</Trans> : <Trans>Cancel this appointment?</Trans>}</strong>
          <p>
            <Trans>It leaves today’s queue. The patient’s record stays untouched.</Trans>
          </p>
          <div className="cal-popover-foot">
            <Button variant="outline" onClick={() => setEnding(null)}>
              <Trans>Keep appointment</Trans>
            </Button>
            <Button variant="destructive" data-testid="confirm-appt-end" onClick={() => setStatus(ending)}>
              {ending === 'no_show' ? <Trans>Mark no-show</Trans> : <Trans>Cancel appointment</Trans>}
            </Button>
          </div>
        </div>
      ) : (
        <>
          <div className="appointment-actions">
            {a.status === 'booked' && (
              <Button variant="outline" onClick={() => setStatus('checked_in')}>
                <Trans>Check in</Trans>
              </Button>
            )}
            {(a.status === 'booked' || a.status === 'checked_in') && (
              <Button data-testid="start-visit-appt" onClick={() => dispatch({ type: 'startEncounter', appointmentId: a.id })}>
                <StethoscopeIcon size={14} aria-hidden /> <Trans>Start visit</Trans>
              </Button>
            )}
            {a.status === 'in_consult' && (
              <Button data-testid="complete-appt" onClick={() => setStatus('completed')}>
                <CheckCircleIcon size={14} aria-hidden /> <Trans>Complete</Trans>
              </Button>
            )}
          </div>
          {/* A checked-in patient can still leave, be marked no-show or be
              moved — the same exits as a booked appointment (BUG-15). An
              in-consult appointment can only be cancelled outright. */}
          {(a.status === 'booked' || a.status === 'checked_in' || a.status === 'in_consult') && (
            <div className="appointment-secondary">
              {a.status !== 'in_consult' && (
                <button type="button" className="text-button" onClick={() => onReschedule(a.id)}>
                  <PenIcon size={13} aria-hidden /> <Trans>Reschedule</Trans>
                </button>
              )}
              {a.status !== 'in_consult' && (
                <button type="button" className="text-button" onClick={() => setEnding('no_show')}>
                  <UserCrossIcon size={13} aria-hidden /> <Trans>No-show</Trans>
                </button>
              )}
              <button type="button" className="text-button" onClick={() => setEnding('cancelled')}>
                <Trans>Cancel</Trans>
              </button>
            </div>
          )}
        </>
      )}
    </Popover>
  )
}
