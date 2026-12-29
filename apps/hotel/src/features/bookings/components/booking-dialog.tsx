import { useState, type FormEvent } from 'react'
import { plural } from '@lingui/core/macro'
import { useLingui } from '@lingui/react/macro'
import { useApi, type BookingView } from '@/app/api/api-provider'
import { errorMessage, useQuery } from '@/app/api/use-query'
import { addDays, formatMoney, nightsBetween, parseMoney, toMajorInput, todayKey } from '@/shared/lib/format'
import { Button } from '@/shared/ui/button'
import { Input } from '@/shared/ui/input'
import { Select } from '@/shared/ui/select'
import { Textarea } from '@/shared/ui/textarea'
import { Field } from '@/shared/ui/patterns/fields'
import { Modal } from '@/shared/ui/patterns/modal'
import { buildBookingDraft, type BookingFormProblem } from '../booking-form'

type BookingDialogProps = {
  /** Present when editing a reserved booking; absent when creating one. */
  booking?: BookingView
  currency: string
  onClose: () => void
  onSaved: (bookingId: string) => void
}

export const BookingDialog = ({ booking, currency, onClose, onSaved }: BookingDialogProps) => {
  const api = useApi()
  const { t } = useLingui()

  const guestsQuery = useQuery('guests:all', () => api.listGuests())
  const guests = guestsQuery.data ?? []

  const [guestId, setGuestId] = useState(booking?.guest_id ?? '')
  const [checkIn, setCheckIn] = useState(booking?.check_in_date ?? todayKey())
  const [checkOut, setCheckOut] = useState(booking?.check_out_date ?? addDays(todayKey(), 1))
  const [roomId, setRoomId] = useState(booking?.room_id ?? '')
  const [adults, setAdults] = useState(String(booking?.adults ?? 2))
  const [children, setChildren] = useState(String(booking?.children ?? 0))
  const [rateInput, setRateInput] = useState(booking ? toMajorInput(booking.nightly_rate) : '')
  const [notes, setNotes] = useState(booking?.notes ?? '')
  const [error, setError] = useState<string | undefined>(undefined)
  const [saving, setSaving] = useState(false)

  const nights = nightsBetween(checkIn, checkOut)
  const datesValid = nights > 0

  // Only rooms free for the chosen dates are offered; the booking being
  // edited does not block its own room.
  const availableQuery = useQuery(
    `available:${checkIn}:${checkOut}:${booking?.id ?? ''}:${datesValid}`,
    () =>
      datesValid
        ? api.listAvailableRooms({ checkIn, checkOut, excludeBooking: booking?.id })
        : Promise.resolve([]),
  )
  const availableRooms = availableQuery.data ?? []

  const noGuests = guestsQuery.data !== undefined && guests.length === 0
  const noRooms =
    datesValid && availableQuery.data !== undefined && availableRooms.length === 0

  const guestOptions = [
    { value: '', label: t`Select a guest…` },
    ...guests.map((guest) => ({
      value: guest.id,
      label: guest.phone ? `${guest.full_name} · ${guest.phone}` : `${guest.full_name} · ${guest.email}`,
    })),
  ]
  const roomOptions = [
    { value: '', label: t`Select a room…` },
    ...availableRooms.map((room) => ({
      value: room.id,
      label: `${room.number} · ${room.room_type_name} · ${plural(room.room_type_capacity, { one: '# guest', other: '# guests' })}`,
    })),
  ]

  // Availability depends on the dates, so changing a date clears the room pick.
  const changeCheckIn = (value: string) => {
    setCheckIn(value)
    setRoomId('')
  }
  const changeCheckOut = (value: string) => {
    setCheckOut(value)
    setRoomId('')
  }
  // Picking a room fills in its type's base rate; the rate stays editable.
  const changeRoom = (id: string) => {
    setRoomId(id)
    const room = availableRooms.find((item) => item.id === id)
    if (room) setRateInput(toMajorInput(room.base_rate))
  }

  const problemMessage = (problem: BookingFormProblem): string => {
    switch (problem) {
      case 'guest':
        return t`Choose a guest.`
      case 'room':
        return t`Choose an available room.`
      case 'dates':
        return t`Check-out must be after the check-in date.`
      case 'counts':
        return t`Enter at least one guest as whole numbers.`
      case 'rate':
        return t`Enter the nightly rate as a number, for example 1500 or 1500.50.`
    }
  }

  const rate = parseMoney(rateInput)
  const total = rate !== null && datesValid ? rate * nights : undefined

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (saving) return
    const result = buildBookingDraft({
      guestId,
      roomId,
      checkIn,
      checkOut,
      adults,
      children,
      rateInput,
      notes,
    })
    if (result.draft === undefined) {
      setError(problemMessage(result.problem))
      return
    }
    setSaving(true)
    setError(undefined)
    try {
      const saved = booking
        ? await api.updateBooking(booking.id, result.draft)
        : await api.createBooking(result.draft)
      onSaved(saved.id)
    } catch (caught) {
      setError(errorMessage(caught))
      setSaving(false)
    }
  }

  return (
    <Modal wide title={booking ? t`Edit booking` : t`New booking`} onClose={onClose}>
      <form onSubmit={handleSubmit} className="form-grid">
        <Field label={t`Guest`} htmlFor="booking-guest" className="form-span">
          <Select
            id="booking-guest"
            value={guestId}
            onValueChange={setGuestId}
            options={guestOptions}
            disabled={noGuests}
            aria-label={t`Guest`}
          />
        </Field>
        {noGuests && <p className="form-hint form-span">{t`Add a guest first, then book their stay.`}</p>}
        {guestsQuery.error && (
          <p className="form-hint is-bad form-span" role="alert">
            {guestsQuery.error}
          </p>
        )}

        <Field label={t`Check-in`} htmlFor="booking-check-in">
          <Input
            id="booking-check-in"
            type="date"
            value={checkIn}
            onChange={(event) => changeCheckIn(event.target.value)}
            required
          />
        </Field>
        <Field label={t`Check-out`} htmlFor="booking-check-out">
          <Input
            id="booking-check-out"
            type="date"
            value={checkOut}
            onChange={(event) => changeCheckOut(event.target.value)}
            required
          />
        </Field>

        <Field label={t`Room`} htmlFor="booking-room" className="form-span">
          <Select
            id="booking-room"
            value={roomId}
            onValueChange={changeRoom}
            options={roomOptions}
            disabled={!datesValid || noRooms}
            aria-label={t`Room`}
          />
        </Field>
        {!datesValid && (
          <p className="form-hint is-bad form-span">{t`Check-out must be after the check-in date.`}</p>
        )}
        {datesValid && availableQuery.loading && !availableQuery.data && (
          <p className="form-hint form-span">{t`Checking which rooms are free…`}</p>
        )}
        {noRooms && (
          <p className="form-hint is-bad form-span">
            {t`No rooms are free for these dates. Try different dates.`}
          </p>
        )}
        {availableQuery.error && (
          <p className="form-hint is-bad form-span" role="alert">
            {availableQuery.error}
          </p>
        )}

        <Field label={t`Adults`} htmlFor="booking-adults">
          <Input
            id="booking-adults"
            type="number"
            min={0}
            step={1}
            value={adults}
            onChange={(event) => setAdults(event.target.value)}
            required
          />
        </Field>
        <Field label={t`Children`} htmlFor="booking-children">
          <Input
            id="booking-children"
            type="number"
            min={0}
            step={1}
            value={children}
            onChange={(event) => setChildren(event.target.value)}
          />
        </Field>

        <Field label={t`Nightly rate (${currency})`} htmlFor="booking-rate">
          <Input
            id="booking-rate"
            inputMode="decimal"
            value={rateInput}
            onChange={(event) => setRateInput(event.target.value)}
            placeholder="1500.00"
            required
            autoComplete="off"
          />
        </Field>
        <div className="field-total">
          <span className="text-xs font-medium text-muted-foreground">{t`Total`}</span>
          <strong className="text-sm tabular-nums">
            {total === undefined ? '—' : formatMoney(total, currency)}
          </strong>
          {datesValid && (
            <span className="text-xs text-muted-foreground">
              {plural(nights, { one: '# night', other: '# nights' })}
            </span>
          )}
        </div>

        <Field label={t`Notes`} htmlFor="booking-notes" className="form-span">
          <Textarea
            id="booking-notes"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            rows={2}
            placeholder={t`Late arrival, extra bed, anything the front desk should know`}
          />
        </Field>

        {error && (
          <p className="form-hint is-bad form-span" role="alert">
            {error}
          </p>
        )}
        <div className="panel-footer form-span">
          <Button variant="outline" onClick={onClose}>
            {t`Cancel`}
          </Button>
          <Button type="submit" disabled={saving || noGuests}>
            {saving ? t`Saving…` : booking ? t`Save changes` : t`Book room`}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
