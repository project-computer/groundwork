import { monthGrid, pad, shiftDays } from './format'
import type { Appointment, AppointmentStatus } from '../domain/types'

/**
 * Scheduling rules shared by the calendar and the store UI.
 *
 * Clinics occasionally double-book on purpose (emergencies, two vets sharing a
 * room), so a clash is surfaced as a warning the user must acknowledge rather
 * than a hard rejection. Only appointments that still occupy the vet's time
 * count as conflicts.
 */

const ACTIVE_STATUSES = new Set<AppointmentStatus>(['booked', 'checked_in', 'in_consult'])

export interface AppointmentSlot {
  vetName: string
  startsAt: string
  durationMin: number
}

const toRange = (slot: AppointmentSlot) => {
  const start = Date.parse(slot.startsAt)
  return { start, end: start + slot.durationMin * 60_000 }
}

/**
 * The first active appointment for the same veterinarian that overlaps the
 * slot. An empty `vetName` (unassigned) never conflicts — in a clinic
 * without a staff directory, unassigned slots are the common case.
 */
export const findAppointmentConflict = (
  appointments: Appointment[],
  slot: AppointmentSlot,
  excludeId?: string,
): Appointment | undefined => {
  const { start, end } = toRange(slot)
  if (Number.isNaN(start) || !slot.vetName.trim()) return undefined
  return appointments.find((appt) => {
    if (appt.id === excludeId || appt.vetName !== slot.vetName) return false
    if (!ACTIVE_STATUSES.has(appt.status)) return false
    const other = toRange(appt)
    if (Number.isNaN(other.start)) return false
    return start < other.end && other.start < end
  })
}

/** True when the slot starts before `now`; backdated entries stay allowed. */
export const isPastSlot = (slot: AppointmentSlot, now: number = Date.now()): boolean => {
  const { start } = toRange(slot)
  return !Number.isNaN(start) && start < now
}

/* ---------- Calendar slot math ---------- */

/** Appointment timestamps share the clinic-offset convention used by seeds and bookings. */
export const CLINIC_TZ_SUFFIX = '+07:00'

const CLINIC_OFFSET_MS = 7 * 60 * 60 * 1000

/**
 * The current instant formatted with the clinic offset (+07:00), the
 * convention every booking uses. Walk-ins stamp with this instead of a
 * UTC `now()` so a 01:30 ICT walk-in lands on today's board rather than
 * yesterday's (BUG-13).
 */
export const clinicNowIso = (at: Date = new Date()): string =>
  `${new Date(at.getTime() + CLINIC_OFFSET_MS).toISOString().slice(0, 19)}${CLINIC_TZ_SUFFIX}`

/**
 * The clinic calendar day (YYYY-MM-DD, +07:00) an appointment timestamp
 * falls on. Offset-carrying instants are converted; naive strings keep
 * the historic slice behaviour (they are already clinic-local text).
 */
export const apptDay = (iso: string): string => {
  const trimmed = iso.trim()
  if (!/(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed)) return trimmed.slice(0, 10)
  const instant = Date.parse(trimmed)
  if (Number.isNaN(instant)) return trimmed.slice(0, 10)
  return new Date(instant + CLINIC_OFFSET_MS).toISOString().slice(0, 10)
}

/** The seven day-keys (YYYY-MM-DD) of the Monday-start week containing `iso`. */
export const weekDays = (iso: string): string[] => {
  const d = new Date(`${iso}T12:00:00Z`)
  const weekday = d.getUTCDay() // 0 = Sunday
  const monday = shiftDays(iso, weekday === 0 ? -6 : 1 - weekday)
  return Array.from({ length: 7 }, (_, i) => shiftDays(monday, i))
}

/** The six Monday-start weeks of seven YYYY-MM-DD keys covering the month of `iso`. */
export const monthWeeks = (iso: string): string[][] => {
  const days = monthGrid(iso)
  return Array.from({ length: 6 }, (_, index) => days.slice(index * 7, index * 7 + 7))
}

export const dayLabel = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' })

export const monthLabel = (iso: string) =>
  new Date(`${iso.slice(0, 7)}-01T12:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })

export const weekdayShort = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short' })

/** One full day of hour rows: the time grid always renders 00:00–23:00. */
export const HOURS: number[] = Array.from({ length: 24 }, (_, i) => i)

/** Hour the time grid scrolls to when the selected day is not today. */
export const DEFAULT_SCROLL_HOUR = 8

/** Drag-to-create resolution and the duration used for a plain click on an empty slot. */
const SNAP_MIN = 15
export const DEFAULT_SLOT_MIN = 30

/** Minutes in one day of the time grid. */
export const DAY_MINUTES = 24 * 60

/** Clamps minutes-from-midnight into the rendered day. */
export const clampMinutes = (minutes: number): number => Math.min(DAY_MINUTES, Math.max(0, minutes))

/** Renders minutes-from-midnight as HH:MM (day overflow wraps for labels). */
export const minutesLabel = (abs: number): string => `${pad(Math.floor(abs / 60) % 24)}:${pad(abs % 60)}`

/** Snaps minutes-from-midnight to the drag grid, clamped to the day. */
export const snapMinutes = (minutes: number, step: number = SNAP_MIN): number =>
  clampMinutes(Math.round(minutes / step) * step)

/** Minutes from midnight of an appointment timestamp (clinic-offset ISO). */
export const minutesIntoDay = (iso: string): number => {
  const trimmed = iso.trim()
  if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed)) {
    const instant = Date.parse(trimmed)
    if (!Number.isNaN(instant)) {
      const clinic = new Date(instant + CLINIC_OFFSET_MS)
      return clampMinutes(clinic.getUTCHours() * 60 + clinic.getUTCMinutes())
    }
  }
  const hour = Number(trimmed.slice(11, 13))
  const minute = Number(trimmed.slice(14, 16))
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return 0
  return clampMinutes(hour * 60 + minute)
}

/** `2026-12-07` plus minutes from midnight → clinic-offset timestamp. */
export const isoAtMinutes = (dayIso: string, minutes: number): string => {
  const clamped = Math.min(DAY_MINUTES - 1, clampMinutes(minutes))
  return `${dayIso}T${pad(Math.floor(clamped / 60))}:${pad(clamped % 60)}:00${CLINIC_TZ_SUFFIX}`
}

/* ---------- Time-grid layout ---------- */

/**
 * One appointment placed in the day column. Overlapping appointments share
 * the hour with `columns` equal lanes: `column` is the lane (0-based) and
 * `columns` the lane count of the overlap group, so each block gets
 * `width = 100 / columns` and `left = column * width`.
 */
export interface LaidOutAppointment {
  appointment: Appointment
  startMin: number
  endMin: number
  column: number
  columns: number
}

/**
 * Google-Calendar-style overlap layout: appointments are clustered into
 * groups that transitively overlap, then greedily packed into lanes within
 * each group. Non-overlapping appointments keep the full width.
 */
export const layoutDay = (appointments: Appointment[]): LaidOutAppointment[] => {
  const items: LaidOutAppointment[] = appointments
    .map((appointment) => {
      const startMin = minutesIntoDay(appointment.startsAt)
      const endMin = clampMinutes(startMin + Math.max(1, appointment.durationMin))
      return { appointment, startMin, endMin, column: 0, columns: 1 }
    })
    .toSorted((a, b) => a.startMin - b.startMin || b.endMin - a.endMin || a.appointment.id.localeCompare(b.appointment.id))

  let cluster: LaidOutAppointment[] = []
  let clusterEnd = -1

  const flush = () => {
    const columnEnds: number[] = []
    for (const item of cluster) {
      const free = columnEnds.findIndex((end) => end <= item.startMin)
      if (free === -1) {
        item.column = columnEnds.length
        columnEnds.push(item.endMin)
      } else {
        item.column = free
        columnEnds[free] = item.endMin
      }
    }
    const columns = Math.max(1, columnEnds.length)
    for (const item of cluster) item.columns = columns
    cluster = []
    clusterEnd = -1
  }

  for (const item of items) {
    if (cluster.length > 0 && item.startMin >= clusterEnd) flush()
    cluster.push(item)
    clusterEnd = Math.max(clusterEnd, item.endMin)
  }
  flush()
  return items
}

/** Pixel box of an appointment inside a day column of `hourHeight` px per hour. */
export interface EventBox {
  top: number
  height: number
}

export const eventBox = (startMin: number, durationMin: number, hourHeight: number): EventBox => ({
  top: (startMin / 60) * hourHeight,
  height: (Math.max(0, durationMin) / 60) * hourHeight,
})

/** The visible range label of a drag selection, e.g. `09:15 – 10:00`. */
export const rangeLabel = (startMin: number, endMin: number): string =>
  endMin === startMin ? minutesLabel(startMin) : `${minutesLabel(startMin)} – ${minutesLabel(endMin)}`
