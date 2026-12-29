import { i18n } from '@lingui/core'

/** Currencies offered in Settings; each has two minor-unit digits. */
export const CURRENCIES = ['THB', 'USD', 'EUR', 'GBP'] as const

const MINOR_UNITS_PER_MAJOR = 100

/**
 * Money is stored as integer minor units (satang for THB) and never as a
 * float, so totals stay exact.
 */
export const formatMoney = (minorUnits: number, currency: string): string => {
  const major = minorUnits / MINOR_UNITS_PER_MAJOR
  try {
    return new Intl.NumberFormat(i18n.locale || 'en', {
      style: 'currency',
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(major)
  } catch {
    return `${currency} ${major.toFixed(2)}`
  }
}

/**
 * Parses a typed major-unit amount ("1,250.50") into integer minor units.
 * Returns null when the text is not a non-negative amount with at most two
 * decimals, so the form refuses it instead of silently rounding.
 */
export const parseMoney = (input: string): number | null => {
  const cleaned = input.replace(/,/g, '').trim()
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null
  const [whole = '0', fraction = ''] = cleaned.split('.')
  const minor = Number(whole) * MINOR_UNITS_PER_MAJOR + Number(fraction.padEnd(2, '0'))
  return Number.isSafeInteger(minor) ? minor : null
}

/** Minor units back to a plain editable string ("1500.00"). */
export const toMajorInput = (minorUnits: number): string =>
  (minorUnits / MINOR_UNITS_PER_MAJOR).toFixed(2)

const dateKeyPattern = /^\d{4}-\d{2}-\d{2}$/

const asUtc = (dateKey: string): Date => new Date(`${dateKey}T00:00:00Z`)

/** Calendar date (`YYYY-MM-DD`) in the active locale, without timezone shifts. */
export const formatDate = (dateKey: string): string => {
  if (!dateKeyPattern.test(dateKey)) return dateKey
  return new Intl.DateTimeFormat(i18n.locale || 'en', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(asUtc(dateKey))
}

/** Timestamp (ISO instant) in the browser's local timezone. */
export const formatDateTime = (iso: string): string => {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return new Intl.DateTimeFormat(i18n.locale || 'en', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

/** Whole nights between two calendar dates (check-out minus check-in). */
export const nightsBetween = (checkIn: string, checkOut: string): number => {
  if (!dateKeyPattern.test(checkIn) || !dateKeyPattern.test(checkOut)) return 0
  return Math.round((asUtc(checkOut).getTime() - asUtc(checkIn).getTime()) / 86_400_000)
}

/** Today's calendar date in the browser's local timezone as `YYYY-MM-DD`. */
export const todayKey = (): string => {
  const now = new Date()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${now.getFullYear()}-${month}-${day}`
}

export const addDays = (dateKey: string, days: number): string => {
  const date = asUtc(dateKey)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

export const initials = (name: string): string => {
  const words = name.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return '?'
  const first = words[0]?.[0] ?? ''
  const last = words.length > 1 ? (words[words.length - 1]?.[0] ?? '') : ''
  return (first + last).toUpperCase()
}

/** Guest label for "2 adults, 1 child" style summaries. */
export const partySize = (adults: number, children: number): number => adults + children
