import { useEffect, useMemo, useState } from 'react'
import { plural } from '@lingui/core/macro'
import { Trans, useLingui } from '@lingui/react/macro'
import { AltArrowLeftIcon } from '@solar-icons/react/linear/alt-arrow-left'
import { AltArrowRightIcon } from '@solar-icons/react/linear/alt-arrow-right'
import { CalendarPlusIcon } from '@solar-icons/react/linear/calendar-plus'
import { PageHeader, Panel } from '@/shared/ui/patterns/fields'
import { useClinic } from '@/app/store/store'
import { compareTime, shiftDays, shiftMonth, todayKey } from '@/shared/lib/format'
import { DatePicker } from '@/shared/ui/patterns/date-picker'
import {
  apptDay,
  dayLabel,
  DEFAULT_SLOT_MIN,
  findAppointmentConflict,
  isoAtMinutes,
  monthLabel,
  weekDays,
  type AppointmentSlot,
} from '@/shared/lib/schedule'
import type { Appointment } from '@/shared/domain/types'
import { Button } from '@/shared/ui/button'
import { AppointmentDetails } from './components/appointment-details'
import { BookingDialog, type BookingDialogState, type BookingDraft } from './components/booking-dialog'
import { MiniCalendar } from './components/mini-calendar'
import { MonthCalendar } from './components/month-calendar'
import { QuickCreate } from './components/quick-create'
import { TimeGrid, type SlotSelection } from './components/time-grid'
import { UpcomingList } from './components/upcoming-list'
import { WaitingQueue } from './components/waiting-queue'
import type { AnchorPoint } from './components/popover'

/**
 * Appointments & queue View — the calendar composition root. The Google-
 * Calendar-style time grid (day/week), month board, quick-create and details
 * popovers live in components beside this file; this owns the selected date,
 * mode, popover state and the reducer dispatches.
 */

type CalendarMode = 'day' | 'week' | 'month'

export const ScheduleView = () => {
  const { t } = useLingui()
  const { data, dispatch } = useClinic()
  const [dayIso, setDayIso] = useState(todayKey())
  const [mode, setMode] = useState<CalendarMode>('day')
  const [dialog, setDialog] = useState<BookingDialogState | null>(null)
  const [quickCreate, setQuickCreate] = useState<{ slot: SlotSelection; anchor: AnchorPoint } | null>(null)
  const [details, setDetails] = useState<{ id: string; anchor: AnchorPoint } | null>(null)

  const dayAppointments = useMemo(
    () =>
      data.appointments
        .filter((a) => apptDay(a.startsAt) === dayIso)
        .toSorted((a, b) => compareTime(a.startsAt, b.startsAt)),
    [data.appointments, dayIso],
  )
  const weekAppointments = useMemo(() => {
    const byDay = new Map<string, Appointment[]>()
    for (const a of data.appointments) {
      const key = apptDay(a.startsAt)
      const list = byDay.get(key) ?? []
      list.push(a)
      byDay.set(key, list)
    }
    return byDay
  }, [data.appointments])
  const daysWithAppointments = useMemo(() => new Set(data.appointments.map((a) => apptDay(a.startsAt))), [data.appointments])
  const waiting = dayAppointments.filter((a) => a.status === 'checked_in')
  const upcoming = data.appointments
    .filter((a) => a.status === 'booked' && apptDay(a.startsAt) > dayIso)
    .toSorted((a, b) => compareTime(a.startsAt, b.startsAt))
    .slice(0, 6)
  const detailsAppointment = details ? data.appointments.find((a) => a.id === details.id) : undefined
  const detailsPatient = detailsAppointment ? data.patients.find((p) => p.id === detailsAppointment.patientId) : undefined
  const detailsOwner = detailsPatient ? data.owners.find((o) => o.id === detailsPatient.ownerId) : undefined

  const closeOverlays = () => {
    setQuickCreate(null)
    setDetails(null)
  }

  const navigate = (next: string) => {
    setDayIso(next)
    closeOverlays()
  }

  const changeMode = (next: CalendarMode) => {
    setMode(next)
    closeOverlays()
  }

  const step = (delta: number) =>
    navigate(mode === 'week' ? shiftDays(dayIso, delta * 7) : mode === 'month' ? shiftMonth(dayIso, delta) : shiftDays(dayIso, delta))

  const openBookingAt = (iso: string, time: string, durationMin: number, draftOverrides: Partial<BookingDraft> = {}) => {
    closeOverlays()
    setDialog({
      mode: 'book',
      override: false,
      draft: { patientId: data.patients[0]?.id ?? '', date: iso, time, durationMin, reason: '', vetName: '', ...draftOverrides },
    })
  }

  const openBooking = () => openBookingAt(dayIso, '10:00', DEFAULT_SLOT_MIN)

  const openMoreOptions = (draft: BookingDraft) => {
    closeOverlays()
    setDialog({ mode: 'book', override: false, draft })
  }

  const openReschedule = (appointmentId: string, overrides: Partial<BookingDraft> = {}) => {
    const appt = data.appointments.find((a) => a.id === appointmentId)
    if (!appt) return
    closeOverlays()
    setDialog({
      mode: 'reschedule',
      appointmentId,
      override: false,
      draft: {
        patientId: appt.patientId,
        date: apptDay(appt.startsAt),
        time: appt.startsAt.slice(11, 16),
        durationMin: appt.durationMin,
        reason: appt.reason,
        vetName: appt.vetName,
        ...overrides,
      },
    })
  }

  /** A drop or resize that lands on an occupied vet slot reopens the dialog so the clash is visible. */
  const attemptReschedule = (appointmentId: string, slot: AppointmentSlot) => {
    if (findAppointmentConflict(data.appointments, slot, appointmentId)) {
      openReschedule(appointmentId, {
        date: apptDay(slot.startsAt),
        time: slot.startsAt.slice(11, 16),
        durationMin: slot.durationMin,
      })
      return
    }
    dispatch({ type: 'rescheduleAppointment', id: appointmentId, startsAt: slot.startsAt, durationMin: slot.durationMin })
  }

  const moveAppointment = (appointment: Appointment, iso: string, startMin: number) =>
    attemptReschedule(appointment.id, {
      vetName: appointment.vetName,
      startsAt: isoAtMinutes(iso, startMin),
      durationMin: appointment.durationMin,
    })

  const resizeAppointment = (appointment: Appointment, durationMin: number) =>
    attemptReschedule(appointment.id, { vetName: appointment.vetName, startsAt: appointment.startsAt, durationMin })

  const selectSlot = (slot: SlotSelection, anchor: AnchorPoint) => {
    setDetails(null)
    setQuickCreate({ slot, anchor })
  }

  const selectAppointment = (appointment: Appointment, anchor: AnchorPoint) => {
    setQuickCreate(null)
    setDetails({ id: appointment.id, anchor })
  }

  // Google Calendar keyboard shortcuts: d/w/m switch views, t jumps to today,
  // arrows step through the calendar, c/n start a booking. Ignored while a
  // field, dialog or popover owns the keyboard.
  useEffect(() => {
    const go = (next: string) => {
      setDayIso(next)
      setQuickCreate(null)
      setDetails(null)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return
      const target = event.target as HTMLElement | null
      if (target?.closest('input, select, textarea, [contenteditable="true"], [role="combobox"]')) return
      if (dialog) return
      if (quickCreate || details) {
        if (event.key === 'Escape') {
          setQuickCreate(null)
          setDetails(null)
        }
        return
      }
      if (event.key === 'ArrowLeft' || event.key === 'k') {
        go(mode === 'week' ? shiftDays(dayIso, -7) : mode === 'month' ? shiftMonth(dayIso, -1) : shiftDays(dayIso, -1))
      } else if (event.key === 'ArrowRight' || event.key === 'j') {
        go(mode === 'week' ? shiftDays(dayIso, 7) : mode === 'month' ? shiftMonth(dayIso, 1) : shiftDays(dayIso, 1))
      } else if (event.key === 'd') {
        setMode('day')
      } else if (event.key === 'w') {
        setMode('week')
      } else if (event.key === 'm') {
        setMode('month')
      } else if (event.key === 't') {
        go(todayKey())
      } else if (event.key === 'c' || event.key === 'n') {
        setDialog({
          mode: 'book',
          override: false,
          draft: { patientId: data.patients[0]?.id ?? '', date: dayIso, time: '10:00', durationMin: DEFAULT_SLOT_MIN, reason: '', vetName: '' },
        })
      } else {
        return
      }
      event.preventDefault()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [dayIso, mode, dialog, quickCreate, details, data.patients])

  const weekDaysOfIso = weekDays(dayIso)
  const modeLabel =
    mode === 'day' ? dayLabel(dayIso) : mode === 'week' ? <Trans>Week of {dayLabel(weekDaysOfIso[0])}</Trans> : monthLabel(dayIso)

  return (
    <>
      <PageHeader
        title={t`Appointments & queue`}
        description={t`Book, check in and run the day. Walk-ins land in the waiting queue.`}
        action={
          <Button onClick={openBooking}>
            <CalendarPlusIcon size={16} aria-hidden /> <Trans>Book appointment</Trans>
          </Button>
        }
      />
      <div className="toolbar">
        <div className="date-nav">
          <button type="button" className="small-button today-button" onClick={() => navigate(todayKey())}>
            <Trans>Today</Trans>
          </button>
          <button
            type="button"
            className="icon-button"
            onClick={() => step(-1)}
            aria-label={mode === 'week' ? t`Previous week` : mode === 'month' ? t`Previous month` : t`Previous day`}
          >
            <AltArrowLeftIcon size={17} aria-hidden />
          </button>
          <button
            type="button"
            className="icon-button"
            onClick={() => step(1)}
            aria-label={mode === 'week' ? t`Next week` : mode === 'month' ? t`Next month` : t`Next day`}
          >
            <AltArrowRightIcon size={17} aria-hidden />
          </button>
          <strong>{modeLabel}</strong>
          <DatePicker className="date-picker-inline" label={t`Jump to date`} value={dayIso} onChange={navigate} />
        </div>
        <div className="seg" role="group" aria-label={t`Calendar mode`}>
          {(['day', 'week', 'month'] as const).map((m) => (
            <button key={m} type="button" aria-pressed={mode === m} className={mode === m ? 'active' : ''} onClick={() => changeMode(m)}>
              {m === 'day' ? <Trans>Day</Trans> : m === 'week' ? <Trans>Week</Trans> : <Trans>Month</Trans>}
            </button>
          ))}
        </div>
      </div>

      {mode === 'day' ? (
        <div className="dashboard-grid">
          <Panel title={t`Schedule — ${dayLabel(dayIso)}`} description={plural(dayAppointments.length, { one: '# appointment', other: '# appointments' })}>
            <TimeGrid
              days={[dayIso]}
              appointments={dayAppointments}
              patients={data.patients}
              selectedId={details?.id}
              onSlotSelect={selectSlot}
              onAppointmentSelect={selectAppointment}
              onAppointmentMove={moveAppointment}
              onAppointmentResize={resizeAppointment}
            />
          </Panel>
          <div className="side-stack">
            <MiniCalendar key={dayIso.slice(0, 7)} dayIso={dayIso} daysWithAppointments={daysWithAppointments} onSelectDay={navigate} />
            <WaitingQueue waiting={waiting} onReschedule={openReschedule} />
            <UpcomingList upcoming={upcoming} onReschedule={openReschedule} />
          </div>
        </div>
      ) : mode === 'week' ? (
        <Panel title={t`Week overview`} description={t`Drag empty space to book, drag an appointment to move it, or its bottom edge to resize.`}>
          <TimeGrid
            days={weekDaysOfIso}
            appointments={data.appointments}
            patients={data.patients}
            selectedId={details?.id}
            onSlotSelect={selectSlot}
            onAppointmentSelect={selectAppointment}
            onAppointmentMove={moveAppointment}
            onAppointmentResize={resizeAppointment}
            onDaySelect={(iso) => {
              navigate(iso)
              setMode('day')
            }}
          />
        </Panel>
      ) : (
        <MonthCalendar
          dayIso={dayIso}
          byDay={weekAppointments}
          patients={data.patients}
          onSelectDay={(iso) => {
            navigate(iso)
            setMode('day')
          }}
          onAppointmentSelect={selectAppointment}
        />
      )}

      {quickCreate && (
        <QuickCreate slot={quickCreate.slot} anchor={quickCreate.anchor} onClose={() => setQuickCreate(null)} onMoreOptions={openMoreOptions} />
      )}
      {details && detailsAppointment && (
        <AppointmentDetails
          appointment={detailsAppointment}
          patient={detailsPatient}
          owner={detailsOwner}
          anchor={details.anchor}
          onClose={() => setDetails(null)}
          onReschedule={openReschedule}
        />
      )}
      {dialog && <BookingDialog state={dialog} onChange={setDialog} onClose={() => setDialog(null)} />}
    </>
  )
}
