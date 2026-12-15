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
export const WaitingQueue = ({ waiting }: { waiting: Appointment[] }) => {
  const { t } = useLingui()
  const { data, dispatch } = useClinic()
  const [walkInOpen, setWalkInOpen] = useState(false)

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
