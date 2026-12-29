import { useState } from 'react'
import { useLingui } from '@lingui/react/macro'
import { AddCircleIcon } from '@solar-icons/react/linear/add-circle'
import { useApi, type Guest } from '@/app/api/api-provider'
import { useQuery } from '@/app/api/use-query'
import { Button } from '@/shared/ui/button'
import { DataTable, TableRow } from '@/shared/ui/patterns/data-table'
import { ErrorState, PageHeader, SearchField } from '@/shared/ui/patterns/fields'
import { GuestDialog } from './components/guest-dialog'
import { GuestProfile } from './components/guest-profile'

type DialogState =
  | { mode: 'create' }
  /** `reopenProfile` sends the user back to the guest profile after saving. */
  | { mode: 'edit'; guest: Guest; reopenProfile: boolean }
  | undefined

export const GuestsView = () => {
  const api = useApi()
  const { t } = useLingui()
  const [search, setSearch] = useState('')
  const [selectedId, setSelectedId] = useState<string | undefined>(undefined)
  const [dialog, setDialog] = useState<DialogState>(undefined)

  const guestsQuery = useQuery(`guests:${search}`, () => api.listGuests(search))
  const settingsQuery = useQuery('settings', () => api.getSettings())
  const currency = settingsQuery.data?.currency ?? 'THB'
  const guests = guestsQuery.data ?? []

  return (
    <>
      <PageHeader
        title={t`Guests`}
        description={t`People who stay with the hotel, their contact details and stay history.`}
        action={
          <Button onClick={() => setDialog({ mode: 'create' })}>
            <AddCircleIcon size={16} aria-hidden />
            {t`Add guest`}
          </Button>
        }
      />

      <SearchField
        value={search}
        onValueChange={setSearch}
        placeholder={t`Search by name, phone or email`}
        aria-label={t`Search guests`}
      />

      {guestsQuery.error && <ErrorState message={guestsQuery.error} onRetry={guestsQuery.reload} />}
      {!guestsQuery.data && guestsQuery.loading && (
        <p className="loading-note">{t`Loading guests…`}</p>
      )}

      {guestsQuery.data && (
        <DataTable
          className="guests-table"
          columns={[t`Guest`, t`Phone`, t`Email`, t`Nationality`, null]}
          isEmpty={guests.length === 0}
          empty={
            search.trim()
              ? t`No guests match this search.`
              : t`No guests yet. Add the first guest to start booking stays.`
          }
        >
          {guests.map((guest) => (
            <TableRow key={guest.id} onActivate={() => setSelectedId(guest.id)}>
              <div className="cell-stack">
                <strong>{guest.full_name}</strong>
                {guest.notes && <span className="cell-sub">{guest.notes}</span>}
              </div>
              <span>{guest.phone || '—'}</span>
              <span>{guest.email || '—'}</span>
              <span>{guest.nationality || '—'}</span>
              <div className="row-actions">
                <Button
                  size="xs"
                  variant="outline"
                  onClick={(event) => {
                    event.stopPropagation()
                    setDialog({ mode: 'edit', guest, reopenProfile: false })
                  }}
                >
                  {t`Edit`}
                </Button>
              </div>
            </TableRow>
          ))}
        </DataTable>
      )}

      {selectedId && (
        <GuestProfile
          guestId={selectedId}
          currency={currency}
          onClose={() => setSelectedId(undefined)}
          onEdit={(guest) => {
            setSelectedId(undefined)
            setDialog({ mode: 'edit', guest, reopenProfile: true })
          }}
        />
      )}

      {dialog?.mode === 'create' && (
        <GuestDialog
          onClose={() => setDialog(undefined)}
          onSaved={() => {
            setDialog(undefined)
            guestsQuery.reload()
          }}
        />
      )}
      {dialog?.mode === 'edit' && (
        <GuestDialog
          guest={dialog.guest}
          onClose={() => setDialog(undefined)}
          onSaved={(guestId) => {
            setDialog(undefined)
            guestsQuery.reload()
            if (dialog.reopenProfile) setSelectedId(guestId)
          }}
        />
      )}
    </>
  )
}
