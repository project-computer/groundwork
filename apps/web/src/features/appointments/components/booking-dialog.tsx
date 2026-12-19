import { useState } from 'react'
import { Plural, Trans, useLingui } from '@lingui/react/macro'
import { DangerTriangleIcon } from '@solar-icons/react/linear/danger-triangle'
import { Field } from '@/shared/ui/patterns/fields'
import { Select } from '@/shared/ui/select'
import { DatePicker } from '@/shared/ui/patterns/date-picker'
import { Modal } from '@/shared/ui/patterns/modal'
import { useClinic } from '@/app/store/store'
import { formatClinicTime } from '@/shared/lib/format'
import { CLINIC_TZ_SUFFIX, findAppointmentConflict, isPastSlot, type AppointmentSlot } from '@/shared/lib/schedule'
import { Button } from '@/shared/ui/button'
import { Input } from '@/shared/ui/input'

export interface BookingDraft {
  patientId: string
  date: string
  time: string
  durationMin: number
  reason: string
  /** Free-text veterinarian name — the P0 build has no staff directory. */
  vetName: string
}

export interface BookingDialogState {
  mode: 'book' | 'reschedule'
  appointmentId?: string
  draft: BookingDraft
  override: boolean
}

/**
 * Book / reschedule dialog (2026-10-30 plan, phase C), extracted from the
 * ScheduleView body. Owns the live clash check — a double-booking only saves
 * once the user acknowledges it — and the book/reschedule dispatches; the
 * grids own the draft state and open the dialog.
 */
export const BookingDialog = ({
  state,
  onChange,
  onClose,
}: {
  state: BookingDialogState
  onChange: (next: BookingDialogState) => void
  onClose: () => void
}) => {
  const { t } = useLingui()
  const { data, dispatch } = useClinic()
  const [error, setError] = useState<string | null>(null)

  const draftSlot: AppointmentSlot | null =
    state.draft.date && state.draft.time
      ? {
          vetName: state.draft.vetName.trim(),
          startsAt: `${state.draft.date}T${state.draft.time}:00${CLINIC_TZ_SUFFIX}`,
          durationMin: state.draft.durationMin,
        }
      : null
  const conflict = draftSlot ? findAppointmentConflict(data.appointments, draftSlot, state.appointmentId) : undefined
  const conflictPatientName = conflict
    ? (data.patients.find((p) => p.id === conflict.patientId)?.name ?? t`Another patient`)
    : undefined
  const conflictVetName = conflict?.vetName || t`This veterinarian`
  const inPast = draftSlot ? isPastSlot(draftSlot) : false

  const submit = () => {
    const { mode, appointmentId, draft } = state
    if (!draft.patientId || !draft.date || !draft.time) {
      setError(t`Choose a patient, a date and a time.`)
      return
    }
    // A clash is only saved once the user has explicitly acknowledged it.
    if (conflict && !state.override) {
      setError(t`That time is already booked. Pick another time or tick “Book anyway”.`)
      return
    }
    setError(null)
    const startsAt = `${draft.date}T${draft.time}:00${CLINIC_TZ_SUFFIX}`
    if (mode === 'book') {
      dispatch({
        type: 'bookAppointment',
        appointment: {
          patientId: draft.patientId,
          startsAt,
          durationMin: draft.durationMin,
          reason: draft.reason || 'Consultation',
          vetName: draft.vetName.trim(),
        },
      })
    } else if (appointmentId) {
      dispatch({ type: 'rescheduleAppointment', id: appointmentId, startsAt, durationMin: draft.durationMin })
    }
    onClose()
  }

  return (
    <Modal
      label={state.mode === 'book' ? t`Book appointment` : t`Reschedule appointment`}
      title={state.mode === 'book' ? <Trans>Book appointment</Trans> : <Trans>Reschedule appointment</Trans>}
      subtitle={<Trans>Appointments are saved to the local clinic database.</Trans>}
      onClose={onClose}
    >
      <div className="form-grid">
        <Field label={t`Patient`} htmlFor="bk-patient">
          <Select
            id="bk-patient"
            name="patient"
            value={state.draft.patientId}
            disabled={state.mode === 'reschedule'}
            onValueChange={(patientId) => onChange({ ...state, draft: { ...state.draft, patientId } })}
            options={data.patients.map((p) => ({
              value: p.id,
              label: (
                <>
                  {p.name} — {data.owners.find((o) => o.id === p.ownerId)?.name}
                </>
              ),
            }))}
          />
        </Field>
        <Field label={t`Veterinarian (optional)`} htmlFor="bk-vet">
          <Input
            id="bk-vet"
            name="vet-name"
            autoComplete="off"
            value={state.draft.vetName}
            placeholder={t`e.g. Dr. Pim Chaiyasit`}
            onChange={(e) => onChange({ ...state, draft: { ...state.draft, vetName: e.target.value } })}
          />
        </Field>
        <Field label={t`Date`} htmlFor="bk-date">
          <DatePicker
            id="bk-date"
            label={t`Appointment date`}
            value={state.draft.date}
            onChange={(date) => onChange({ ...state, draft: { ...state.draft, date } })}
          />
        </Field>
        <Field label={t`Time`} htmlFor="bk-time">
          <Input id="bk-time" name="appointment-time" type="time" value={state.draft.time} onChange={(e) => onChange({ ...state, draft: { ...state.draft, time: e.target.value } })} />
        </Field>
        <Field label={t`Duration`} htmlFor="bk-duration">
          <Select
            id="bk-duration"
            name="duration"
            value={state.draft.durationMin}
            onValueChange={(durationMin) => onChange({ ...state, draft: { ...state.draft, durationMin } })}
            options={[...new Set([15, 20, 30, 45, 60, state.draft.durationMin])].toSorted((a, b) => a - b).map((m) => ({
              value: m,
              label: <Plural value={m} one="# minute" other="# minutes" />,
            }))}
          />
        </Field>
        <Field label={t`Reason`} htmlFor="bk-reason">
          <Input id="bk-reason" name="appointment-reason" autoComplete="off" value={state.draft.reason} placeholder={t`e.g. Annual vaccination…`} onChange={(e) => onChange({ ...state, draft: { ...state.draft, reason: e.target.value } })} />
        </Field>
      </div>
      {conflict && (
        <div className="form-warning" role="alert">
          <DangerTriangleIcon size={15} aria-hidden />
          <div>
            <strong>
              {t`${conflictVetName} is already booked at ${formatClinicTime(conflict.startsAt)}`}
            </strong>
            <span>
              {conflictPatientName} · {conflict.reason} · <Trans>{conflict.durationMin} min</Trans>
            </span>
            <label className="form-warning-override">
              <input
                type="checkbox"
                name="override"
                checked={state.override}
                onChange={(e) => onChange({ ...state, override: e.target.checked })}
              />
              <Trans>Book anyway — double-book this veterinarian</Trans>
            </label>
          </div>
        </div>
      )}
      {inPast && !conflict && (
        <p className="form-hint">
          <Trans>This appointment starts in the past. Saving is allowed for record-keeping.</Trans>
        </p>
      )}
      {error && (
        <p id="booking-error" className="form-hint is-bad" role="alert">
          {error}
        </p>
      )}
      <div className="panel-footer">
        <Button variant="outline" onClick={onClose}>
          <Trans>Cancel</Trans>
        </Button>
        <Button onClick={submit} data-testid="save-appointment">
          {state.mode === 'book' ? <Trans>Book appointment</Trans> : <Trans>Save new time</Trans>}
        </Button>
      </div>
    </Modal>
  )
}
