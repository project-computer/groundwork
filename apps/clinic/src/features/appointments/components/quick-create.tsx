import { useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { CloseIcon } from '@solar-icons/react/linear/close'
import { Field } from '@/shared/ui/patterns/fields'
import { Select } from '@/shared/ui/select'
import { useClinic } from '@/app/store/store'
import { dayLabel, isoAtMinutes, minutesLabel } from '@/shared/lib/schedule'
import type { SlotSelection } from './time-grid'
import { Button } from '@/shared/ui/button'
import type { BookingDraft } from './booking-dialog'
import { Popover, type AnchorPoint } from './popover'

const DURATIONS = [15, 20, 30, 45, 60]

const minutesOfTime = (value: string): number => {
  const [hour, minute] = value.split(':').map(Number)
  return Number.isFinite(hour) && Number.isFinite(minute) ? hour * 60 + minute : 0
}

/**
 * Google-Calendar-style quick create: click or drag an empty slot and the
 * small form opens on the spot with patient, reason, time and duration.
 * Saving books straight away; "More options" hands the draft to the full
 * booking dialog (veterinarian, clash override, date editing).
 */
export const QuickCreate = ({
  slot,
  anchor,
  onClose,
  onMoreOptions,
}: {
  slot: SlotSelection
  anchor: AnchorPoint
  onClose: () => void
  onMoreOptions: (draft: BookingDraft) => void
}) => {
  const { t } = useLingui()
  const { data, dispatch } = useClinic()
  const [patientId, setPatientId] = useState(data.patients[0]?.id ?? '')
  const [reason, setReason] = useState('')
  const [startMin, setStartMin] = useState(slot.startMin)
  const [durationMin, setDurationMin] = useState(Math.max(15, slot.endMin - slot.startMin))

  const draft: BookingDraft = {
    patientId,
    date: slot.dayIso,
    time: minutesLabel(startMin),
    durationMin,
    reason,
    vetName: '',
  }

  const save = () => {
    if (!patientId) return
    dispatch({
      type: 'bookAppointment',
      appointment: {
        patientId,
        startsAt: isoAtMinutes(slot.dayIso, startMin),
        durationMin,
        reason: reason || 'Consultation',
        vetName: '',
      },
    })
    onClose()
  }

  return (
    <Popover anchor={anchor} label={t`New appointment`} onClose={onClose} className="quick-create">
      <header className="cal-popover-head">
        <strong>
          <Trans>New appointment</Trans>
        </strong>
        <button type="button" className="icon-button" onClick={onClose} aria-label={t`Close quick create`}>
          <CloseIcon size={15} aria-hidden />
        </button>
      </header>
      <p className="cal-popover-when">{dayLabel(slot.dayIso)}</p>
      <Field label={t`Patient`} htmlFor="qc-patient">
        <Select
          id="qc-patient"
          value={patientId}
          onValueChange={setPatientId}
          options={data.patients.map((patient) => ({ value: patient.id, label: patient.name }))}
        />
      </Field>
      <Field label={t`Reason`} htmlFor="qc-reason">
        <input
          id="qc-reason"
          name="quick-reason"
          autoComplete="off"
          autoFocus
          value={reason}
          placeholder={t`e.g. Vaccination…`}
          onChange={(event) => setReason(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') save()
          }}
        />
      </Field>
      <div className="quick-create-times">
        <Field label={t`Starts`} htmlFor="qc-time">
          <input id="qc-time" name="quick-time" type="time" value={minutesLabel(startMin)} onChange={(event) => setStartMin(minutesOfTime(event.target.value))} />
        </Field>
        <Field label={t`Duration`} htmlFor="qc-duration">
          <Select
            id="qc-duration"
            value={durationMin}
            onValueChange={setDurationMin}
            options={[...new Set([...DURATIONS, durationMin])].toSorted((a, b) => a - b).map((minutes) => ({
              value: minutes,
              label: <Trans>{minutes} min</Trans>,
            }))}
          />
        </Field>
      </div>
      <footer className="cal-popover-foot">
        <Button variant="outline" onClick={() => onMoreOptions(draft)}>
          <Trans>More options</Trans>
        </Button>
        <Button onClick={save} disabled={!patientId} data-testid="quick-create-save">
          <Trans>Save</Trans>
        </Button>
      </footer>
    </Popover>
  )
}
