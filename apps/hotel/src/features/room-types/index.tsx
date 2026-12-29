import { useState } from 'react'
import { plural } from '@lingui/core/macro'
import { useLingui } from '@lingui/react/macro'
import { AddCircleIcon } from '@solar-icons/react/linear/add-circle'
import { LayersIcon } from '@solar-icons/react/linear/layers'
import { useApi, type RoomType } from '@/app/api/api-provider'
import { errorMessage, useQuery } from '@/app/api/use-query'
import { formatMoney } from '@/shared/lib/format'
import { Button } from '@/shared/ui/button'
import { DataTable } from '@/shared/ui/patterns/data-table'
import { EmptyState, ErrorState, PageHeader, Pill } from '@/shared/ui/patterns/fields'
import { RoomTypeDialog } from './components/room-type-dialog'

type DialogState = { mode: 'create' } | { mode: 'edit'; roomType: RoomType } | undefined

export const RoomTypesView = () => {
  const api = useApi()
  const { t } = useLingui()
  const [dialog, setDialog] = useState<DialogState>(undefined)
  const [busyId, setBusyId] = useState<string | undefined>(undefined)
  const [actionError, setActionError] = useState<string | undefined>(undefined)

  const roomTypesQuery = useQuery('room-types:all', () => api.listRoomTypes(true))
  const roomsQuery = useQuery('rooms:active', () => api.listRooms({}))
  const settingsQuery = useQuery('settings', () => api.getSettings())
  const currency = settingsQuery.data?.currency ?? 'THB'

  const roomTypes = roomTypesQuery.data ?? []
  const rooms = roomsQuery.data ?? []
  const activeRoomCount = (roomTypeId: string) =>
    rooms.filter((room) => room.room_type_id === roomTypeId).length

  const reloadAll = () => {
    roomTypesQuery.reload()
    roomsQuery.reload()
  }

  const toggleArchive = async (roomType: RoomType) => {
    if (busyId) return
    setBusyId(roomType.id)
    setActionError(undefined)
    try {
      if (roomType.archived_at === null) {
        await api.archiveRoomType(roomType.id)
      } else {
        await api.restoreRoomType(roomType.id)
      }
      roomTypesQuery.reload()
    } catch (caught) {
      setActionError(errorMessage(caught))
    } finally {
      setBusyId(undefined)
    }
  }

  return (
    <>
      <PageHeader
        title={t`Room types`}
        description={t`Categories of room with their capacity, nightly base rate and amenities.`}
        action={
          <Button onClick={() => setDialog({ mode: 'create' })}>
            <AddCircleIcon size={16} aria-hidden />
            {t`Add room type`}
          </Button>
        }
      />

      {roomTypesQuery.error && (
        <ErrorState message={roomTypesQuery.error} onRetry={roomTypesQuery.reload} />
      )}
      {actionError && (
        <div className="banner banner-bad" role="alert">
          {actionError}
        </div>
      )}
      {!roomTypesQuery.data && roomTypesQuery.loading && (
        <p className="loading-note">{t`Loading room types…`}</p>
      )}

      {roomTypesQuery.data && (
        <DataTable
          className="room-types-table"
          columns={[
            t`Type`,
            t`Capacity`,
            t`Rate / night`,
            t`Amenities`,
            t`Rooms`,
            null,
          ]}
          isEmpty={roomTypes.length === 0}
          empty={
            <EmptyState
              icon={<LayersIcon size={18} aria-hidden />}
              title={t`No room types yet`}
              hint={t`Create a room type first, then add rooms to it.`}
              action={
                <Button className="mt-3" onClick={() => setDialog({ mode: 'create' })}>
                  <AddCircleIcon size={16} aria-hidden />
                  {t`Add room type`}
                </Button>
              }
            />
          }
        >
          {roomTypes.map((roomType) => {
            const archived = roomType.archived_at !== null
            return (
              <div key={roomType.id} className="table-row">
                <div className="cell-stack">
                  <strong>{roomType.name}</strong>
                  {roomType.description && <span className="cell-sub">{roomType.description}</span>}
                  {archived && <Pill tone="muted">{t`Archived`}</Pill>}
                </div>
                <span>{plural(roomType.capacity, { one: '# guest', other: '# guests' })}</span>
                <span>{formatMoney(roomType.base_rate, currency)}</span>
                <span className="amenity-cell">
                  {roomType.amenities.length > 0 ? roomType.amenities.join(', ') : '—'}
                </span>
                <span>{activeRoomCount(roomType.id)}</span>
                <div className="row-actions">
                  {!archived && (
                    <Button
                      size="xs"
                      variant="outline"
                      onClick={() => setDialog({ mode: 'edit', roomType })}
                    >
                      {t`Edit`}
                    </Button>
                  )}
                  <Button
                    size="xs"
                    variant={archived ? 'outline' : 'ghost'}
                    disabled={busyId === roomType.id}
                    onClick={() => void toggleArchive(roomType)}
                  >
                    {archived ? t`Restore` : t`Archive`}
                  </Button>
                </div>
              </div>
            )
          })}
        </DataTable>
      )}

      {dialog?.mode === 'create' && (
        <RoomTypeDialog
          currency={currency}
          onClose={() => setDialog(undefined)}
          onSaved={() => {
            setDialog(undefined)
            reloadAll()
          }}
        />
      )}
      {dialog?.mode === 'edit' && (
        <RoomTypeDialog
          roomType={dialog.roomType}
          currency={currency}
          onClose={() => setDialog(undefined)}
          onSaved={() => {
            setDialog(undefined)
            reloadAll()
          }}
        />
      )}
    </>
  )
}
