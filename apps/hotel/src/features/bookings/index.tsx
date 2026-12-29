import { useState } from 'react'
import { plural } from '@lingui/core/macro'
import { useLingui } from '@lingui/react/macro'
import { AddCircleIcon } from '@solar-icons/react/linear/add-circle'
import { useApi, type BookingStatus, type BookingView } from '@/app/api/api-provider'
import { useQuery } from '@/app/api/use-query'
import { formatDate, formatMoney } from '@/shared/lib/format'
import { bookingStatusLabel, bookingStatusTone } from '@/shared/lib/labels'
import { Button } from '@/shared/ui/button'
import { DataTable, TableRow } from '@/shared/ui/patterns/data-table'
import { ErrorState, PageHeader, Pill } from '@/shared/ui/patterns/fields'
import { BookingDetail } from './components/booking-detail'
import { BookingDialog } from './components/booking-dialog'

type StatusFilter = BookingStatus | 'all'

const STATUS_FILTERS: readonly StatusFilter[] = [
  'all',
  'reserved',
  'checked_in',
  'checked_out',
  'cancelled',
  'no_show',
]

type DialogState =
  | { mode: 'create' }
  | { mode: 'detail'; bookingId: string }
  | { mode: 'edit'; booking: BookingView }
  | undefined

export const BookingsView = () => {
  const api = useApi()
  const { t } = useLingui()
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [dialog, setDialog] = useState<DialogState>(undefined)

  const bookingsQuery = useQuery(`bookings:${statusFilter}`, () =>
    api.listBookings({ status: statusFilter === 'all' ? undefined : statusFilter }),
  )
  const settingsQuery = useQuery('settings', () => api.getSettings())
  const currency = settingsQuery.data?.currency ?? 'THB'
  const bookings = bookingsQuery.data ?? []

  return (
    <>
      <PageHeader
        title={t`Bookings`}
        description={t`Reservations, check-ins and check-outs. A room turns occupied at check-in and needs cleaning after check-out.`}
        action={
          <Button onClick={() => setDialog({ mode: 'create' })}>
            <AddCircleIcon size={16} aria-hidden />
            {t`New booking`}
          </Button>
        }
      />

      <div className="board-toolbar">
        <div className="seg seg-wrap" role="group" aria-label={t`Filter bookings by status`}>
          {STATUS_FILTERS.map((filter) => (
            <button
              key={filter}
              type="button"
              className={statusFilter === filter ? 'active' : undefined}
              aria-pressed={statusFilter === filter}
              onClick={() => setStatusFilter(filter)}
            >
              {filter === 'all' ? t`All` : bookingStatusLabel(filter)}
            </button>
          ))}
        </div>
      </div>

      {bookingsQuery.error && (
        <ErrorState message={bookingsQuery.error} onRetry={bookingsQuery.reload} />
      )}
      {!bookingsQuery.data && bookingsQuery.loading && (
        <p className="loading-note">{t`Loading bookings…`}</p>
      )}

      {bookingsQuery.data && (
        <DataTable
          className="bookings-table"
          columns={[t`Guest`, t`Room`, t`Stay`, t`Status`, t`Total`, null]}
          isEmpty={bookings.length === 0}
          empty={
            statusFilter === 'all'
              ? t`No bookings yet. Add a guest, then book a room for them.`
              : t`No bookings with this status.`
          }
        >
          {bookings.map((booking) => (
            <TableRow
              key={booking.id}
              onActivate={() => setDialog({ mode: 'detail', bookingId: booking.id })}
            >
              <div className="cell-stack">
                <strong>{booking.guest_name}</strong>
                <span className="cell-sub">{booking.guest_phone || booking.guest_email || '—'}</span>
              </div>
              <div className="cell-stack">
                <strong>{booking.room_number}</strong>
                <span className="cell-sub">{booking.room_type_name}</span>
              </div>
              <div className="cell-stack">
                <strong>
                  {formatDate(booking.check_in_date)} → {formatDate(booking.check_out_date)}
                </strong>
                <span className="cell-sub">
                  {plural(booking.nights, { one: '# night', other: '# nights' })} ·{' '}
                  {plural(booking.adults + booking.children, { one: '# guest', other: '# guests' })}
                </span>
              </div>
              <span>
                <Pill tone={bookingStatusTone[booking.status]} dot>
                  {bookingStatusLabel(booking.status)}
                </Pill>
              </span>
              <span className="tabular-nums">{formatMoney(booking.total_amount, currency)}</span>
              <span className="row-chevron" aria-hidden>
                ›
              </span>
            </TableRow>
          ))}
        </DataTable>
      )}

      {dialog?.mode === 'create' && (
        <BookingDialog
          currency={currency}
          onClose={() => setDialog(undefined)}
          onSaved={() => {
            setDialog(undefined)
            bookingsQuery.reload()
          }}
        />
      )}
      {dialog?.mode === 'detail' && (
        <BookingDetail
          bookingId={dialog.bookingId}
          currency={currency}
          onClose={() => setDialog(undefined)}
          onChanged={bookingsQuery.reload}
          onEdit={(booking) => setDialog({ mode: 'edit', booking })}
        />
      )}
      {dialog?.mode === 'edit' && (
        <BookingDialog
          booking={dialog.booking}
          currency={currency}
          onClose={() => setDialog({ mode: 'detail', bookingId: dialog.booking.id })}
          onSaved={() => {
            setDialog(undefined)
            bookingsQuery.reload()
          }}
        />
      )}
    </>
  )
}
