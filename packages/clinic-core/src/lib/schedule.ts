import { mondayOfWeek, pad, shiftDays } from './format'
import type { Appointment, AppointmentStatus } from '../domain/types'

const ACTIVE_STATUSES = new Set<AppointmentStatus>(['booked', 'checked_in', 'in_consult'])
const DAYS_PER_WEEK = 7
const HOURS_PER_DAY = 24
const MINUTES_PER_HOUR = 60
const MS_PER_MINUTE = 60_000
const MINUTES_PER_DAY = HOURS_PER_DAY * MINUTES_PER_HOUR
const CLINIC_UTC_OFFSET_HOURS = 7
const CLINIC_OFFSET_MS = CLINIC_UTC_OFFSET_HOURS * MINUTES_PER_HOUR * MS_PER_MINUTE

export interface AppointmentSlot {
  vetName: string
  startsAt: string
  durationMin: number
}

const toRange = (slot: AppointmentSlot) => {
  const start = Date.parse(slot.startsAt)
  return { start, end: start + slot.durationMin * MS_PER_MINUTE }
}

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

export const isPastSlot = (slot: AppointmentSlot, now: number = Date.now()): boolean => {
  const { start } = toRange(slot)
  return !Number.isNaN(start) && start < now
}

export const CLINIC_TZ_SUFFIX = '+07:00'

export const clinicNowIso = (at: Date = new Date()): string =>
  `${new Date(at.getTime() + CLINIC_OFFSET_MS).toISOString().slice(0, 19)}${CLINIC_TZ_SUFFIX}`

export const apptDay = (iso: string): string => {
  const trimmed = iso.trim()
  if (!/(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed)) return trimmed.slice(0, 10)
  const instant = Date.parse(trimmed)
  if (Number.isNaN(instant)) return trimmed.slice(0, 10)
  return new Date(instant + CLINIC_OFFSET_MS).toISOString().slice(0, 10)
}

export const clinicTodayKey = (at: Date = new Date()): string => apptDay(clinicNowIso(at))

export const weekDays = (iso: string): string[] => {
  const monday = mondayOfWeek(iso)
  return Array.from({ length: DAYS_PER_WEEK }, (_, offset) => shiftDays(monday, offset))
}

export const dayLabel = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' })

export const monthLabel = (iso: string) =>
  new Date(`${iso.slice(0, 7)}-01T12:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })

export const weekdayShort = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short' })

export const HOURS: number[] = Array.from({ length: HOURS_PER_DAY }, (_, hour) => hour)

export const DEFAULT_SCROLL_HOUR = 8

const SNAP_STEP_MIN = 15
export const DEFAULT_SLOT_MIN = 30

export const DAY_MINUTES = MINUTES_PER_DAY

export const clampMinutes = (minutes: number): number => Math.min(DAY_MINUTES, Math.max(0, minutes))

export const minutesLabel = (minutes: number): string => `${pad(Math.floor(minutes / MINUTES_PER_HOUR) % HOURS_PER_DAY)}:${pad(minutes % MINUTES_PER_HOUR)}`

export const snapMinutes = (minutes: number, step: number = SNAP_STEP_MIN): number =>
  clampMinutes(Math.round(minutes / step) * step)

export const minutesIntoDay = (iso: string): number => {
  const trimmed = iso.trim()
  if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed)) {
    const instant = Date.parse(trimmed)
    if (!Number.isNaN(instant)) {
      const clinic = new Date(instant + CLINIC_OFFSET_MS)
      return clampMinutes(clinic.getUTCHours() * MINUTES_PER_HOUR + clinic.getUTCMinutes())
    }
  }
  const hour = Number(trimmed.slice(11, 13))
  const minute = Number(trimmed.slice(14, 16))
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return 0
  return clampMinutes(hour * MINUTES_PER_HOUR + minute)
}

export const isoAtMinutes = (dayIso: string, minutes: number): string => {
  const clamped = Math.min(DAY_MINUTES - 1, clampMinutes(minutes))
  return `${dayIso}T${pad(Math.floor(clamped / MINUTES_PER_HOUR))}:${pad(clamped % MINUTES_PER_HOUR)}:00${CLINIC_TZ_SUFFIX}`
}

export interface LaidOutAppointment {
  appointment: Appointment
  startMin: number
  endMin: number
  column: number
  columns: number
}

export const layoutDay = (appointments: Appointment[]): LaidOutAppointment[] => {
  const items: LaidOutAppointment[] = appointments
    .map((appointment) => {
      const startMin = minutesIntoDay(appointment.startsAt)
      const endMin = clampMinutes(startMin + Math.max(1, appointment.durationMin))
      return { appointment, startMin, endMin, column: 0, columns: 1 }
    })
    .toSorted((a, b) => a.startMin - b.startMin || b.endMin - a.endMin || a.appointment.id.localeCompare(b.appointment.id))

  let overlapGroup: LaidOutAppointment[] = []
  let groupEnd = -1

  const assignColumns = () => {
    const columnEnds: number[] = []
    for (const item of overlapGroup) {
      const freeColumn = columnEnds.findIndex((end) => end <= item.startMin)
      if (freeColumn === -1) {
        item.column = columnEnds.length
        columnEnds.push(item.endMin)
      } else {
        item.column = freeColumn
        columnEnds[freeColumn] = item.endMin
      }
    }
    const columns = Math.max(1, columnEnds.length)
    for (const item of overlapGroup) item.columns = columns
    overlapGroup = []
    groupEnd = -1
  }

  for (const item of items) {
    if (overlapGroup.length > 0 && item.startMin >= groupEnd) assignColumns()
    overlapGroup.push(item)
    groupEnd = Math.max(groupEnd, item.endMin)
  }
  assignColumns()
  return items
}

export interface EventBox {
  top: number
  height: number
}

export const eventBox = (startMin: number, durationMin: number, hourHeight: number): EventBox => ({
  top: (startMin / MINUTES_PER_HOUR) * hourHeight,
  height: (Math.max(0, durationMin) / MINUTES_PER_HOUR) * hourHeight,
})

export const rangeLabel = (startMin: number, endMin: number): string =>
  endMin === startMin ? minutesLabel(startMin) : `${minutesLabel(startMin)} – ${minutesLabel(endMin)}`
