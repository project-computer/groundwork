import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import { useLingui } from '@lingui/react/macro'
import { formatClinicTime, todayKey } from '@/shared/lib/format'
import {
  apptDay,
  clampMinutes,
  dayLabel,
  DAY_MINUTES,
  DEFAULT_SCROLL_HOUR,
  DEFAULT_SLOT_MIN,
  eventBox,
  HOURS,
  layoutDay,
  minutesIntoDay,
  minutesLabel,
  rangeLabel,
  snapMinutes,
  weekdayShort,
  type LaidOutAppointment,
} from '@/shared/lib/schedule'
import type { Appointment, Patient } from '@/shared/domain/types'
import { anchorOf, type AnchorPoint } from './popover'

/**
 * Google-Calendar-style time grid shared by the day and week views: one
 * scrollable 24-hour canvas, appointments positioned by start time and
 * duration with overlapping ones side by side, a live now-line, and pointer
 * gestures for create (drag empty space), move (drag an appointment) and
 * resize (drag its bottom edge). The parent owns the popovers the gestures
 * open and the reducer dispatches.
 */

/** Pixels per hour. Also handed to CSS as `--hour-height` so the grid lines cannot drift. */
const HOUR_HEIGHT = 56
/** Shortest rendered appointment, so a 10-minute booking is still clickable. */
const MIN_EVENT_HEIGHT = 22
/** Pointer travel before a press on an appointment becomes a drag instead of a click. */
const DRAG_THRESHOLD = 4

export interface SlotSelection {
  dayIso: string
  startMin: number
  endMin: number
}

type DragState =
  | { kind: 'create'; dayIso: string; anchorMin: number; startMin: number; endMin: number }
  | { kind: 'move'; id: string; durationMin: number; dayIso: string; startMin: number; originX: number; originY: number; moved: boolean }
  | { kind: 'resize'; id: string; dayIso: string; startMin: number; durationMin: number; originalMin: number }

interface TimeGridProps {
  days: string[]
  appointments: Appointment[]
  patients: Patient[]
  /** Appointment whose details popover is open, highlighted in the grid. */
  selectedId?: string
  onSlotSelect: (slot: SlotSelection, anchor: AnchorPoint) => void
  onAppointmentSelect: (appointment: Appointment, anchor: AnchorPoint) => void
  onAppointmentMove: (appointment: Appointment, dayIso: string, startMin: number) => void
  onAppointmentResize: (appointment: Appointment, durationMin: number) => void
  /** Week header click: open that day. */
  onDaySelect?: (dayIso: string) => void
}

/** Live clock for the now-line; re-renders on the minute. */
const useNow = () => {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000)
    return () => window.clearInterval(timer)
  }, [])
  return { dayIso: todayKey(now), min: now.getHours() * 60 + now.getMinutes() }
}

export const TimeGrid = ({
  days,
  appointments,
  patients,
  selectedId,
  onSlotSelect,
  onAppointmentSelect,
  onAppointmentMove,
  onAppointmentResize,
  onDaySelect,
}: TimeGridProps) => {
  const { t } = useLingui()
  const gridRef = useRef<HTMLDivElement | null>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const [drag, setDrag] = useState<DragState | null>(null)
  const now = useNow()

  const byDay = useMemo(() => {
    const map = new Map<string, Appointment[]>()
    for (const appointment of appointments) {
      const key = apptDay(appointment.startsAt)
      const list = map.get(key) ?? []
      list.push(appointment)
      map.set(key, list)
    }
    return map
  }, [appointments])

  const laidOut = useMemo(() => {
    const map = new Map<string, LaidOutAppointment[]>()
    for (const day of days) map.set(day, layoutDay(byDay.get(day) ?? []))
    return map
  }, [byDay, days])

  // Start the view at the working day (or at the current hour when today is
  // on screen), like Google Calendar's initial scroll position. The view
  // remounts on day ↔ week switches, so mount-time is the right moment.
  useEffect(() => {
    const scroller = scrollRef.current
    if (!scroller) return
    const current = new Date()
    const minutes = scroller.querySelector('.time-col.today')
      ? current.getHours() * 60 + current.getMinutes()
      : DEFAULT_SCROLL_HOUR * 60
    scroller.scrollTop = Math.max(0, ((minutes - 60) / 60) * HOUR_HEIGHT)
  }, [])

  const appointmentById = (id: string | undefined) => appointments.find((appointment) => appointment.id === id)

  const columnFor = (dayIso: string) =>
    gridRef.current?.querySelector<HTMLElement>(`[data-day-iso="${dayIso}"]`) ?? null

  /** Minutes from midnight for a pointer height inside one day column. */
  const minutesAt = (clientY: number, column: HTMLElement): number => {
    const rect = column.getBoundingClientRect()
    if (rect.height === 0) return 0
    return clampMinutes(((clientY - rect.top) / HOUR_HEIGHT) * 60)
  }

  /** Day column under a pointer's horizontal position. */
  const dayAt = (clientX: number): string | null => {
    const grid = gridRef.current
    if (!grid) return null
    for (const column of grid.querySelectorAll<HTMLElement>('[data-day-iso]')) {
      const rect = column.getBoundingClientRect()
      if (clientX >= rect.left && clientX <= rect.right) return column.dataset.dayIso ?? null
    }
    return null
  }

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !gridRef.current) return
    const target = e.target as HTMLElement
    const column = target.closest<HTMLElement>('[data-day-iso]')
    if (!column) return
    try {
      gridRef.current.setPointerCapture(e.pointerId)
    } catch {
      // Synthetic pointers (tests, some devices) have no active pointer to capture.
    }
    const resizeId = target.closest<HTMLElement>('[data-resize-id]')?.dataset.resizeId
    if (resizeId) {
      const appointment = appointmentById(resizeId)
      if (!appointment) return
      e.preventDefault()
      setDrag({
        kind: 'resize',
        id: appointment.id,
        dayIso: apptDay(appointment.startsAt),
        startMin: minutesIntoDay(appointment.startsAt),
        durationMin: appointment.durationMin,
        originalMin: appointment.durationMin,
      })
      return
    }
    const eventId = target.closest<HTMLElement>('[data-appt-id]')?.dataset.apptId
    if (eventId) {
      const appointment = appointmentById(eventId)
      if (!appointment) return
      e.preventDefault()
      setDrag({
        kind: 'move',
        id: appointment.id,
        durationMin: appointment.durationMin,
        dayIso: apptDay(appointment.startsAt),
        startMin: minutesIntoDay(appointment.startsAt),
        originX: e.clientX,
        originY: e.clientY,
        moved: false,
      })
      return
    }
    e.preventDefault()
    const min = snapMinutes(minutesAt(e.clientY, column))
    setDrag({ kind: 'create', dayIso: column.dataset.dayIso ?? days[0], anchorMin: min, startMin: min, endMin: min })
  }

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag) return
    if (drag.kind === 'create') {
      const column = columnFor(drag.dayIso)
      if (!column) return
      const min = snapMinutes(minutesAt(e.clientY, column))
      setDrag({ ...drag, startMin: Math.min(drag.anchorMin, min), endMin: Math.max(drag.anchorMin, min) })
      return
    }
    if (drag.kind === 'move') {
      if (!drag.moved && Math.hypot(e.clientX - drag.originX, e.clientY - drag.originY) < DRAG_THRESHOLD) return
      const dayIso = dayAt(e.clientX) ?? drag.dayIso
      const column = columnFor(dayIso)
      if (!column) return
      const startMin = Math.min(DAY_MINUTES - drag.durationMin, snapMinutes(minutesAt(e.clientY, column)))
      setDrag({ ...drag, moved: true, dayIso, startMin })
      return
    }
    const column = columnFor(drag.dayIso)
    if (!column) return
    const pointerMin = snapMinutes(minutesAt(e.clientY, column))
    const durationMin = Math.max(15, Math.min(DAY_MINUTES - drag.startMin, pointerMin - drag.startMin))
    setDrag({ ...drag, durationMin })
  }

  const onPointerUp = () => {
    if (!drag) return
    if (drag.kind === 'create') {
      const endMin = drag.endMin > drag.startMin ? drag.endMin : Math.min(DAY_MINUTES, drag.startMin + DEFAULT_SLOT_MIN)
      const column = columnFor(drag.dayIso)
      const rect = column?.getBoundingClientRect()
      onSlotSelect(
        { dayIso: drag.dayIso, startMin: drag.startMin, endMin },
        rect ? { top: rect.top + (drag.startMin / 60) * HOUR_HEIGHT, left: rect.left + 12 } : { top: 0, left: 0 },
      )
    } else if (drag.kind === 'move') {
      const appointment = appointmentById(drag.id)
      if (appointment) {
        if (drag.moved) {
          onAppointmentMove(appointment, drag.dayIso, drag.startMin)
        } else {
          const el = gridRef.current?.querySelector<HTMLElement>(`[data-appt-id="${drag.id}"]`)
          onAppointmentSelect(appointment, el ? anchorOf(el) : { top: 0, left: 0 })
        }
      }
    } else {
      const appointment = appointmentById(drag.id)
      if (appointment && drag.durationMin !== drag.originalMin) onAppointmentResize(appointment, drag.durationMin)
    }
    setDrag(null)
  }

  const onPointerCancel = () => setDrag(null)

  return (
    <div className="time-grid-scroll" ref={scrollRef}>
      <div
        className={`time-grid${drag ? ' dragging' : ''}`}
        ref={gridRef}
        style={
          {
            '--hour-height': `${HOUR_HEIGHT}px`,
            gridTemplateColumns: `52px repeat(${days.length}, minmax(0, 1fr))`,
            // Keep seven week columns legible on narrow screens: the scroller
            // gains a horizontal axis instead of crushing the columns.
            minWidth: days.length > 1 ? `calc(52px + ${days.length} * 84px)` : '100%',
          } as CSSProperties
        }
        role="group"
        aria-label={days.length > 1 ? t`Week calendar` : t`Day calendar`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
      >
        <div className="time-corner" aria-hidden="true" />
        {days.map((day) => {
          const isToday = day === now.dayIso
          const head = (
            <>
              <span>{weekdayShort(day)}</span>
              <strong className={isToday ? 'today' : undefined}>{Number(day.slice(8))}</strong>
            </>
          )
          return onDaySelect && days.length > 1 ? (
            <button type="button" key={day} className={`time-day-head${isToday ? ' today' : ''}`} onClick={() => onDaySelect(day)} aria-label={t`Open ${dayLabel(day)} in the day view`}>
              {head}
            </button>
          ) : (
            <div key={day} className={`time-day-head${isToday ? ' today' : ''}`}>
              {head}
            </div>
          )
        })}
        <div className="time-gutter" aria-hidden="true">
          {HOURS.map((hour) => (
            <span key={hour} className="time-gutter-label" style={{ top: hour * HOUR_HEIGHT }}>
              {minutesLabel(hour * 60)}
            </span>
          ))}
          {days.includes(now.dayIso) && (
            <span className="time-gutter-now" style={{ top: (now.min / 60) * HOUR_HEIGHT }}>
              {minutesLabel(now.min)}
            </span>
          )}
        </div>
        {days.map((day) => {
          const week = laidOut.get(day) ?? []
          return (
            <div className={`time-col${day === now.dayIso ? ' today' : ''}`} data-day-iso={day} key={day}>
              {week.map(({ appointment: a, startMin, endMin, column, columns }) => {
                const patient = patients.find((p) => p.id === a.patientId)
                const box = eventBox(startMin, endMin - startMin, HOUR_HEIGHT)
                const width = 100 / columns
                const label = t`${patient?.name ?? a.reason} at ${formatClinicTime(a.startsAt)}`
                return (
                  <button
                    type="button"
                    key={a.id}
                    data-appt-id={a.id}
                    className={`time-event status-${a.status}${selectedId === a.id ? ' selected' : ''}`}
                    style={{
                      top: box.top,
                      height: Math.max(box.height, MIN_EVENT_HEIGHT),
                      left: `calc(${column * width}% + 2px)`,
                      width: `calc(${width}% - 4px)`,
                    }}
                    aria-label={label}
                    title={label}
                    // Pointer presses are resolved on pointerup (click vs drag);
                    // this only serves keyboard activation.
                    onClick={(e) => {
                      if (e.detail === 0) onAppointmentSelect(a, anchorOf(e.currentTarget))
                    }}
                  >
                    <span className="time-event-time">{formatClinicTime(a.startsAt)}</span>
                    <strong className="time-event-title">{patient?.name ?? t`Unknown`}</strong>
                    <span className="time-event-meta">
                      {a.reason}
                      {a.vetName ? ` · ${a.vetName}` : ''}
                    </span>
                    <span className="time-event-resize" data-resize-id={a.id} aria-hidden="true" />
                  </button>
                )
              })}
              {drag?.kind === 'create' && drag.dayIso === day && (
                <div
                  className="time-draft"
                  aria-hidden="true"
                  style={{
                    top: (drag.startMin / 60) * HOUR_HEIGHT,
                    height: Math.max(((drag.endMin - drag.startMin) / 60) * HOUR_HEIGHT, MIN_EVENT_HEIGHT),
                  }}
                >
                  <span>{rangeLabel(drag.startMin, drag.endMin)}</span>
                </div>
              )}
              {(drag?.kind === 'move' || drag?.kind === 'resize') && drag.dayIso === day && (
                <div
                  className="time-ghost"
                  aria-hidden="true"
                  style={{
                    top: (drag.startMin / 60) * HOUR_HEIGHT,
                    height: Math.max((drag.durationMin / 60) * HOUR_HEIGHT, MIN_EVENT_HEIGHT),
                  }}
                >
                  <span>{minutesLabel(drag.startMin)}</span>
                </div>
              )}
              {day === now.dayIso && <div className="time-now" aria-hidden="true" style={{ top: (now.min / 60) * HOUR_HEIGHT }} />}
            </div>
          )
        })}
      </div>
    </div>
  )
}
