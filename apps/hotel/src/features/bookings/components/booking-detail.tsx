import { useState } from 'react'
import { plural } from '@lingui/core/macro'
import { useLingui } from '@lingui/react/macro'
import { useApi, type BookingView } from '@/app/api/api-provider'
import { errorMessage, useQuery } from '@/app/api/use-query'
import { formatDate, formatDateTime, formatMoney } from '@/shared/lib/format'
import { bookingStatusLabel, bookingStatusTone } from '@/shared/lib/labels'
import { Button } from '@/shared/ui/button'
import { ErrorState, Pill } from '@/shared/ui/patterns/fields'
import { Modal } from '@/shared/ui/patterns/modal'

type BookingDetailProps = {
  bookingId: string
  currency: string
  onClose: () => void
  /** Tells the list to reload after an action changed a booking. */
  onChanged: () => void
  onEdit: (booking: BookingView) => void
}

/**
 * One booking with the actions its status allows: a reserved stay can be
 * checked in, edited, cancelled or marked no-show; a checked-in stay can be
 * checked out. The API decides what is allowed and explains any refusal.
 */
export const BookingDetail = ({
  bookingId,
  currency,
  onClose,
  onChanged,
  onEdit,
}: BookingDetailProps) => {
  const api = useApi()
  const { t } = useLingui()
  const bookingQuery = useQuery(`booking:${bookingId}`, () => api.getBooking(bookingId))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)
  const booking = bookingQuery.data

  const runAction = async (action: () => Promise<BookingView>) => {
    if (busy) return
    setBusy(true)
    setError(undefined)
    try {
      await action()
      onChanged()
      bookingQuery.reload()
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      wide
      title={booking ? `${booking.guest_name} · ${t`Room ${booking.room_number}`}` : t`Booking`}
      onClose={onClose}
    >
      {bookingQuery.error && !booking && (
        <ErrorState message={bookingQuery.error} onRetry={bookingQuery.reload} />
      )}
      {!booking && !bookingQuery.error && <p className="loading-note">{t`Loading booking…`}</p>}
      {booking && (
        <div className="profile-body">
          <div className="detail-status">
            <Pill tone={bookingStatusTone[booking.status]} dot>
              {bookingStatusLabel(booking.status)}
            </Pill>
          </div>

          <dl className="facts-grid">
            <div>
              <dt>{t`Guest`}</dt>
              <dd>
                {booking.guest_name}
                {(booking.guest_phone || booking.guest_email) && (
                  <span className="fact-sub">
                    {[booking.guest_phone, booking.guest_email].filter(Boolean).join(' · ')}
                  </span>
                )}
              </dd>
            </div>
            <div>
              <dt>{t`Room`}</dt>
              <dd>
                {t`Room ${booking.room_number} · ${booking.room_type_name}`}
              </dd>
            </div>
            <div>
              <dt>{t`Stay`}</dt>
              <dd>
                {formatDate(booking.check_in_date)} → {formatDate(booking.check_out_date)}
                <span className="fact-sub">
                  {plural(booking.nights, { one: '# night', other: '# nights' })}
                </span>
              </dd>
            </div>
            <div>
              <dt>{t`Guests`}</dt>
              <dd>
                {plural(booking.adults, { one: '# adult', other: '# adults' })} ·{' '}
                {plural(booking.children, { one: '# child', other: '# children' })}
              </dd>
            </div>
            <div>
              <dt>{t`Nightly rate`}</dt>
              <dd>{formatMoney(booking.nightly_rate, currency)}</dd>
            </div>
            <div>
              <dt>{t`Total`}</dt>
              <dd className="tabular-nums">{formatMoney(booking.total_amount, currency)}</dd>
            </div>
            {booking.notes && (
              <div>
                <dt>{t`Notes`}</dt>
                <dd>{booking.notes}</dd>
              </div>
            )}
            <div>
              <dt>{t`Booked`}</dt>
              <dd>{formatDateTime(booking.booked_at)}</dd>
            </div>
            {booking.checked_in_at && (
              <div>
                <dt>{t`Checked in`}</dt>
                <dd>{formatDateTime(booking.checked_in_at)}</dd>
              </div>
            )}
            {booking.checked_out_at && (
              <div>
                <dt>{t`Checked out`}</dt>
                <dd>{formatDateTime(booking.checked_out_at)}</dd>
              </div>
            )}
            {booking.cancelled_at && (
              <div>
                <dt>{t`Cancelled`}</dt>
                <dd>{formatDateTime(booking.cancelled_at)}</dd>
              </div>
            )}
          </dl>

          {error && (
            <p className="form-hint is-bad" role="alert">
              {error}
            </p>
          )}

          <div className="detail-actions">
            {booking.status === 'reserved' && (
              <>
                <Button disabled={busy} onClick={() => void runAction(() => api.checkInBooking(booking.id))}>
                  {t`Check in`}
                </Button>
                <Button variant="outline" disabled={busy} onClick={() => onEdit(booking)}>
                  {t`Edit`}
                </Button>
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() => void runAction(() => api.markBookingNoShow(booking.id))}
                >
                  {t`No-show`}
                </Button>
                <Button
                  variant="destructive"
                  disabled={busy}
                  onClick={() => void runAction(() => api.cancelBooking(booking.id))}
                >
                  {t`Cancel booking`}
                </Button>
              </>
            )}
            {booking.status === 'checked_in' && (
              <Button disabled={busy} onClick={() => void runAction(() => api.checkOutBooking(booking.id))}>
                {t`Check out`}
              </Button>
            )}
          </div>
        </div>
      )}
    </Modal>
  )
}
