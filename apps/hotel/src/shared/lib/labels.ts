import { i18n } from '@lingui/core'
import { msg } from '@lingui/core/macro'
import type { BookingStatus, RoomStatus } from '@groundwork/hotel-api-client'
import type { Tone } from '@/shared/ui/patterns/fields'

const roomStatusMessages = {
  available: msg`Available`,
  occupied: msg`Occupied`,
  cleaning: msg`Cleaning`,
  out_of_order: msg`Out of order`,
} as const

export const roomStatusLabel = (status: RoomStatus): string => i18n._(roomStatusMessages[status])

export const roomStatusTone: Record<RoomStatus, Tone> = {
  available: 'ok',
  occupied: 'info',
  cleaning: 'warn',
  out_of_order: 'bad',
}

/** Room statuses staff may set directly; `occupied` is owned by check-in / check-out. */
export const MANUAL_ROOM_TARGETS: readonly RoomStatus[] = ['available', 'cleaning', 'out_of_order']

const markRoomMessages = {
  available: msg`Mark available`,
  occupied: msg`Mark occupied`,
  cleaning: msg`Mark cleaning`,
  out_of_order: msg`Mark out of order`,
} as const

export const markRoomLabel = (status: RoomStatus): string => i18n._(markRoomMessages[status])

const bookingStatusMessages = {
  reserved: msg`Reserved`,
  checked_in: msg`Checked in`,
  checked_out: msg`Checked out`,
  cancelled: msg`Cancelled`,
  no_show: msg`No show`,
} as const

export const bookingStatusLabel = (status: BookingStatus): string => i18n._(bookingStatusMessages[status])

export const bookingStatusTone: Record<BookingStatus, Tone> = {
  reserved: 'info',
  checked_in: 'ok',
  checked_out: 'muted',
  cancelled: 'bad',
  no_show: 'warn',
}
