import { nightsBetween, parseMoney } from '@/shared/lib/format'

/** Raw form strings as typed in the booking dialog. */
export type BookingFormValues = {
  guestId: string
  roomId: string
  checkIn: string
  checkOut: string
  adults: string
  children: string
  rateInput: string
  notes: string
}

/** The validated request body shared by create and update. */
export type BookingDraft = {
  guest_id: string
  room_id: string
  check_in_date: string
  check_out_date: string
  adults: number
  children: number
  nightly_rate: number
  notes: string
}

export type BookingFormProblem = 'guest' | 'dates' | 'room' | 'counts' | 'rate'

export type BookingFormResult =
  | { draft: BookingDraft; problem?: undefined }
  | { draft?: undefined; problem: BookingFormProblem }

/**
 * Turns the dialog's raw strings into the request body, refusing the same
 * things the API refuses (bad date order, empty party, unparseable money) so
 * the user gets the message next to the field instead of a round trip.
 */
export const buildBookingDraft = (values: BookingFormValues): BookingFormResult => {
  if (!values.guestId) return { problem: 'guest' }
  if (nightsBetween(values.checkIn, values.checkOut) <= 0) return { problem: 'dates' }
  if (!values.roomId) return { problem: 'room' }

  const adults = Number(values.adults)
  const children = values.children.trim() === '' ? 0 : Number(values.children)
  if (
    !Number.isInteger(adults) ||
    !Number.isInteger(children) ||
    adults < 0 ||
    children < 0 ||
    adults + children === 0
  ) {
    return { problem: 'counts' }
  }

  const nightlyRate = parseMoney(values.rateInput)
  if (nightlyRate === null) return { problem: 'rate' }

  return {
    draft: {
      guest_id: values.guestId,
      room_id: values.roomId,
      check_in_date: values.checkIn,
      check_out_date: values.checkOut,
      adults,
      children,
      nightly_rate: nightlyRate,
      notes: values.notes.trim(),
    },
  }
}
