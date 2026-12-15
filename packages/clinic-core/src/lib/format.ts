/**
 * Pure formatting helpers shared by every platform (extracted from the
 * desktop app's shared/lib/format in Phase 1, ADR-0039). No Lingui, no DOM:
 * localized label maps stay in the desktop app, which re-exports this module
 * so existing `@/shared/lib/format` imports keep working.
 */

export const initials = (name: string): string => {
  return name
    .split(' ')
    .map((part) => part[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()
}

/** Two-digit number, for date keys and clock labels. */
export const pad = (n: number): string => String(n).padStart(2, '0')

/** Local calendar date (YYYY-MM-DD) used to scope "today" views. */
export const todayKey = (now: Date = new Date()): string => {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

/** Shifts a YYYY-MM-DD key by whole days. */
export const shiftDays = (iso: string, days: number): string => {
  const d = new Date(`${iso}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** Shifts a YYYY-MM-DD key by whole months, anchored to the first of the month. */
export const shiftMonth = (iso: string, delta: number): string => {
  const d = new Date(`${iso.slice(0, 7)}-01T12:00:00Z`)
  d.setUTCMonth(d.getUTCMonth() + delta)
  return d.toISOString().slice(0, 10)
}

/** 6-week Monday-start grid of YYYY-MM-DD keys covering the month of `iso`. */
export const monthGrid = (iso: string): string[] => {
  const first = `${iso.slice(0, 7)}-01`
  const weekday = new Date(`${first}T12:00:00Z`).getUTCDay()
  const monday = shiftDays(first, weekday === 0 ? -6 : 1 - weekday)
  return Array.from({ length: 42 }, (_, i) => shiftDays(monday, i))
}

const time = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' })
const date = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

export const formatTime = (iso: string): string => time.format(new Date(iso))
export const formatDate = (iso: string): string => date.format(new Date(iso))

const clinicDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

/**
 * Wall-clock time of a clinic-offset timestamp (Appointment startsAt values
 * carry the clinic offset, e.g. `+07:00`): the HH:MM as written, whatever the
 * device timezone is. Instant timestamps (saved/synced/paid) keep
 * {@link formatTime} — this helper is only for clinic-offset values.
 */
export const formatClinicTime = (iso: string): string => {
  const match = iso.match(/T(\d{2}):(\d{2})/)
  return match ? `${match[1]}:${match[2]}` : formatTime(iso)
}

/** Wall-clock date of a clinic-offset timestamp; see {@link formatClinicTime}. */
export const formatClinicDate = (iso: string): string => (/^\d{4}-\d{2}-\d{2}/.test(iso) ? clinicDate.format(new Date(`${iso.slice(0, 10)}T12:00:00Z`)) : formatDate(iso))

/** Chronological comparison for ISO timestamps — never `localeCompare`. */
export const compareTime = (a: string, b: string): number => Date.parse(a) - Date.parse(b)

/** Age in years/months from a YYYY-MM-DD birth date, e.g. "3 y" / "5 mo". */
export const formatAge = (birthDate: string, today: Date = new Date()): string => {
  const birth = new Date(`${birthDate}T12:00:00`)
  if (Number.isNaN(birth.getTime())) return ''
  let months = (today.getFullYear() - birth.getFullYear()) * 12 + (today.getMonth() - birth.getMonth())
  if (today.getDate() < birth.getDate()) months -= 1
  if (months < 0) return ''
  if (months < 12) return `${months} mo`
  const years = Math.floor(months / 12)
  const rest = months % 12
  return rest === 0 ? `${years} y` : `${years} y ${rest} mo`
}

/** Shared pill tone mapping for statuses across views. */
export const statusTone = (status: string): 'ok' | 'warn' | 'bad' | 'muted' | 'info' => {
  if (status === 'completed') return 'ok'
  if (status === 'booked' || status === 'provisional') return 'info'
  if (status === 'cancelled' || status === 'no_show') return 'bad'
  return 'warn'
}

/** Medical record number: `PT-<year>-<sequence>`, zero-padded to 4 digits. */
export const formatMrn = (sequence: number, year: number = new Date().getFullYear()): string => {
  return `PT-${year}-${String(sequence).padStart(4, '0')}`
}

/** Integer minor units → local currency text (ADR 0005: math stays integral). */
export const formatMoney = (minor: number, currency: string = 'THB'): string =>
  new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(minor / 100)

/** Stock quantities can be fractional (tablets, millilitres) but never noisy. */
export const formatQuantity = (value: number): string =>
  new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(value)

/** Expiry is stored as a month (`YYYY-MM`) and shown as e.g. "Jun 2027". */
export const formatExpiry = (expiry: string | undefined): string => {
  if (!expiry) return '—'
  const parsed = new Date(`${expiry.slice(0, 7)}-01T12:00:00Z`)
  return Number.isNaN(parsed.getTime()) ? expiry : new Intl.DateTimeFormat(undefined, { month: 'short', year: 'numeric' }).format(parsed)
}

/** Human-readable file size (KB/MB) for attachment lists. */
export const formatBytes = (bytes: number): string =>
  bytes >= 1_048_576 ? `${(bytes / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`
