import { i18n, type MessageDescriptor } from '@lingui/core'
import { msg } from '@lingui/core/macro'
import type { Sex, Species } from '@/shared/domain/types'
import type { PaymentMethod, ProductCategory, ProductType, RegulatoryClassification, SaleStatus, StockMovementType } from '@/shared/domain/pharmacy-document'

/**
 * Turns a map of Lingui message descriptors into a map of lazily translated
 * strings. Property access always reads the active locale, so `map[key]`
 * call sites keep working across language switches.
 */
const translatedMap = <K extends string>(messages: Record<K, MessageDescriptor>): Record<K, string> => {
  const output = {} as Record<K, string>
  for (const key of Object.keys(messages) as K[]) {
    Object.defineProperty(output, key, {
      enumerable: true,
      get: () => i18n._(messages[key]),
    })
  }
  return output
}

export const initials = (name: string) => {
  return name
    .split(' ')
    .map((part) => part[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()
}

/** Two-digit number, for date keys and clock labels. */
export const pad = (n: number) => String(n).padStart(2, '0')

/** Local calendar date (YYYY-MM-DD) used to scope "today" views. */
export const todayKey = (now = new Date()) => {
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

export const formatTime = (iso: string) => time.format(new Date(iso))
export const formatDate = (iso: string) => date.format(new Date(iso))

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
export const compareTime = (a: string, b: string) => Date.parse(a) - Date.parse(b)

/** Age in years/months from a YYYY-MM-DD birth date, e.g. "3 y" / "5 mo". */
export const formatAge = (birthDate: string, today = new Date()): string => {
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

export const speciesLabel = translatedMap<Species>({
  Dog: msg`Dog`,
  Cat: msg`Cat`,
  Rabbit: msg`Rabbit`,
  Bird: msg`Bird`,
  Other: msg`Other`,
})

export const sexLabel = translatedMap<Sex>({
  Male: msg`Male`,
  Female: msg`Female`,
  'Male (neutered)': msg`Male (neutered)`,
  'Female (spayed)': msg`Female (spayed)`,
  Unknown: msg`Unknown`,
})

const statusMessages: Record<string, MessageDescriptor> = {
  provisional: msg`provisional`,
  confirmed: msg`confirmed`,
  photo: msg`photo`,
  document: msg`document`,
  booked: msg`booked`,
  checked_in: msg`checked in`,
  in_consult: msg`in consultation`,
  completed: msg`completed`,
  cancelled: msg`cancelled`,
  no_show: msg`no show`,
}

/** Human-readable status label; unknown statuses fall back to the raw value. */
export const statusLabel = (status: string): string => {
  const descriptor = statusMessages[status]
  return descriptor ? i18n._(descriptor) : status.replace(/_/g, ' ')
}

/** Shared pill tone mapping for statuses across views. */
export const statusTone = (status: string): 'ok' | 'warn' | 'bad' | 'muted' | 'info' => {
  if (status === 'completed') return 'ok'
  if (status === 'booked' || status === 'provisional') return 'info'
  if (status === 'cancelled' || status === 'no_show') return 'bad'
  return 'warn'
}

/** Medical record number: `PT-<year>-<sequence>`, zero-padded to 4 digits. */
export const formatMrn = (sequence: number, year = new Date().getFullYear()) => {
  return `PT-${year}-${String(sequence).padStart(4, '0')}`
}

/** Integer minor units → local currency text (ADR 0005: math stays integral). */
export const formatMoney = (minor: number, currency = 'THB'): string =>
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

export const productCategoryLabel = translatedMap<ProductCategory>({
  medicine: msg`Medicine`,
  veterinary_food: msg`Veterinary food`,
  pet_food: msg`Pet food`,
  accessory: msg`Accessory`,
  medical_supply: msg`Medical supply`,
})

export const productTypeLabel = translatedMap<ProductType>({
  medicine: msg`Medicine`,
  food: msg`Food`,
  accessory: msg`Accessory`,
  supply: msg`Supply`,
})

export const regulatoryLabel = translatedMap<RegulatoryClassification>({
  veterinary_medicine: msg`Veterinary medicine`,
  veterinary_food: msg`Veterinary food`,
  general_retail: msg`General retail`,
  medical_supply: msg`Medical supply`,
  controlled: msg`Controlled`,
  unclassified: msg`Unclassified`,
})

export const stockMovementLabel = translatedMap<StockMovementType>({
  purchase_received: msg`Purchase received`,
  retail_sale: msg`Retail sale`,
  clinical_dispensing: msg`Clinical dispensing`,
  customer_return: msg`Customer return`,
  supplier_return: msg`Supplier return`,
  expired: msg`Expired`,
  damaged: msg`Damaged`,
  stock_count: msg`Stock count`,
  internal_consumption: msg`Internal use`,
})

export const paymentMethodLabel = translatedMap<PaymentMethod>({
  cash: msg`Cash`,
  bank_transfer: msg`Bank transfer`,
  qr: msg`QR payment`,
  card: msg`Card`,
  other: msg`Other`,
})

export const saleStatusLabel = translatedMap<SaleStatus>({
  open: msg`Open`,
  paid: msg`Paid`,
  voided: msg`Voided`,
})

/** Human-readable file size (KB/MB) for attachment lists. */
export const formatBytes = (bytes: number): string =>
  bytes >= 1_048_576 ? `${(bytes / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`
