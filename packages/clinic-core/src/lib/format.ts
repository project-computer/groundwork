export const initials = (name: string): string => {
  return name
    .split(' ')
    .map((part) => part[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()
}

export const pad = (n: number): string => String(n).padStart(2, '0')

export const todayKey = (now: Date = new Date()): string => {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

export const shiftDays = (iso: string, days: number): string => {
  const d = new Date(`${iso}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

export const shiftMonth = (iso: string, delta: number): string => {
  const d = new Date(`${iso.slice(0, 7)}-01T12:00:00Z`)
  d.setUTCMonth(d.getUTCMonth() + delta)
  return d.toISOString().slice(0, 10)
}

const DAYS_PER_WEEK = 7
const MONTH_GRID_WEEKS = 6
const MINOR_UNITS_PER_MAJOR = 100
const BYTES_PER_KB = 1024
const BYTES_PER_MB = BYTES_PER_KB * 1024

export const mondayOfWeek = (iso: string): string => {
  const weekday = new Date(`${iso}T12:00:00Z`).getUTCDay()
  return shiftDays(iso, weekday === 0 ? -6 : 1 - weekday)
}

export const monthGrid = (iso: string): string[] => {
  const first = `${iso.slice(0, 7)}-01`
  const monday = mondayOfWeek(first)
  return Array.from({ length: DAYS_PER_WEEK * MONTH_GRID_WEEKS }, (_, index) => shiftDays(monday, index))
}

const time = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' })
const date = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

export const formatTime = (iso: string): string => time.format(new Date(iso))
export const formatDate = (iso: string): string => date.format(new Date(iso))

const clinicDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

export const formatClinicTime = (iso: string): string => {
  const match = iso.match(/T(\d{2}):(\d{2})/)
  return match ? `${match[1]}:${match[2]}` : formatTime(iso)
}

export const formatClinicDate = (iso: string): string => (/^\d{4}-\d{2}-\d{2}/.test(iso) ? clinicDate.format(new Date(`${iso.slice(0, 10)}T12:00:00Z`)) : formatDate(iso))

export const compareTime = (a: string, b: string): number => Date.parse(a) - Date.parse(b)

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

export const statusTone = (status: string): 'ok' | 'warn' | 'bad' | 'muted' | 'info' => {
  if (status === 'completed') return 'ok'
  if (status === 'booked' || status === 'provisional') return 'info'
  if (status === 'cancelled' || status === 'no_show') return 'bad'
  return 'warn'
}

export const formatMrn = (sequence: number, year: number = new Date().getFullYear()): string => {
  return `PT-${year}-${String(sequence).padStart(4, '0')}`
}

export const formatMoney = (minor: number, currency: string = 'THB'): string =>
  new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(minor / MINOR_UNITS_PER_MAJOR)

export const formatQuantity = (value: number): string =>
  new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(value)

export const formatExpiry = (expiry: string | undefined): string => {
  if (!expiry) return '—'
  const parsed = new Date(`${expiry.slice(0, 7)}-01T12:00:00Z`)
  return Number.isNaN(parsed.getTime()) ? expiry : new Intl.DateTimeFormat(undefined, { month: 'short', year: 'numeric' }).format(parsed)
}

export const formatBytes = (bytes: number): string =>
  bytes >= BYTES_PER_MB ? `${(bytes / BYTES_PER_MB).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / BYTES_PER_KB))} KB`
