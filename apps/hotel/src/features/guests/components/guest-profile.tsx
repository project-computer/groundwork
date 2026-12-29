import { plural } from '@lingui/core/macro'
import { useLingui } from '@lingui/react/macro'
import { useApi, type Guest } from '@/app/api/api-provider'
import { useQuery } from '@/app/api/use-query'
import { formatDate, formatMoney } from '@/shared/lib/format'
import { bookingStatusLabel, bookingStatusTone } from '@/shared/lib/labels'
import { Button } from '@/shared/ui/button'
import { ErrorState, Pill } from '@/shared/ui/patterns/fields'
import { Modal } from '@/shared/ui/patterns/modal'

type GuestProfileProps = {
  guestId: string
  currency: string
  onClose: () => void
  onEdit: (guest: Guest) => void
}

/** Contact details plus the guest's stay history. */
export const GuestProfile = ({ guestId, currency, onClose, onEdit }: GuestProfileProps) => {
  const api = useApi()
  const { t } = useLingui()
  const guestQuery = useQuery(`guest:${guestId}`, () => api.getGuest(guestId))
  const staysQuery = useQuery(`bookings:guest=${guestId}`, () => api.listBookings({ guestId }))

  const guest = guestQuery.data
  const stays = staysQuery.data ?? []

  return (
    <Modal wide title={guest?.full_name ?? t`Guest`} onClose={onClose}>
      {guestQuery.error && <ErrorState message={guestQuery.error} onRetry={guestQuery.reload} />}
      {!guest && !guestQuery.error && <p className="loading-note">{t`Loading guest…`}</p>}
      {guest && (
        <div className="profile-body">
          <dl className="facts-grid">
            <div>
              <dt>{t`Phone`}</dt>
              <dd>{guest.phone || '—'}</dd>
            </div>
            <div>
              <dt>{t`Email`}</dt>
              <dd>{guest.email || '—'}</dd>
            </div>
            <div>
              <dt>{t`Nationality`}</dt>
              <dd>{guest.nationality || '—'}</dd>
            </div>
            <div>
              <dt>{t`Notes`}</dt>
              <dd>{guest.notes || '—'}</dd>
            </div>
          </dl>

          <div className="profile-actions">
            <Button variant="outline" size="sm" onClick={() => onEdit(guest)}>
              {t`Edit guest`}
            </Button>
          </div>

          <h3 className="section-title">{t`Stay history`}</h3>
          {staysQuery.error && <ErrorState message={staysQuery.error} onRetry={staysQuery.reload} />}
          {!staysQuery.data && staysQuery.loading && (
            <p className="loading-note">{t`Loading stays…`}</p>
          )}
          {staysQuery.data && stays.length === 0 && (
            <p className="empty-inline">{t`No stays yet.`}</p>
          )}
          {stays.length > 0 && (
            <ul className="stay-list">
              {stays.map((stay) => (
                <li key={stay.id} className="stay-row">
                  <div className="cell-stack">
                    <strong>
                      {t`Room ${stay.room_number} · ${stay.room_type_name}`}
                    </strong>
                    <span className="cell-sub">
                      {formatDate(stay.check_in_date)} → {formatDate(stay.check_out_date)} ·{' '}
                      {plural(stay.nights, { one: '# night', other: '# nights' })} ·{' '}
                      {formatMoney(stay.total_amount, currency)}
                    </span>
                  </div>
                  <Pill tone={bookingStatusTone[stay.status]}>{bookingStatusLabel(stay.status)}</Pill>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Modal>
  )
}
