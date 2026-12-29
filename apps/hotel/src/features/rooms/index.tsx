import { useState } from 'react'
import { plural } from '@lingui/core/macro'
import { useLingui } from '@lingui/react/macro'
import { AddCircleIcon } from '@solar-icons/react/linear/add-circle'
import { BedIcon } from '@solar-icons/react/linear/bed'
import { useApi, type RoomStatus, type RoomView } from '@/app/api/api-provider'
import { errorMessage, useQuery } from '@/app/api/use-query'
import { roomStatusLabel } from '@/shared/lib/labels'
import { Button } from '@/shared/ui/button'
import { EmptyState, ErrorState, PageHeader, StatChip, StatChips } from '@/shared/ui/patterns/fields'
import { RoomCard } from './components/room-card'
import { RoomDialog } from './components/room-dialog'

type StatusFilter = RoomStatus | 'all'

const STATUS_FILTERS: readonly StatusFilter[] = [
  'all',
  'available',
  'occupied',
  'cleaning',
  'out_of_order',
]

type DialogState = { mode: 'create' } | { mode: 'edit'; room: RoomView } | undefined

export const RoomsView = () => {
  const api = useApi()
  const { t } = useLingui()

  /** Floor label; floors below ground read as basement levels. */
  const floorLabel = (floor: number) =>
    floor < 0 ? t`Basement ${Math.abs(floor)}` : t`Floor ${floor}`
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [showArchived, setShowArchived] = useState(false)
  const [dialog, setDialog] = useState<DialogState>(undefined)
  const [busyId, setBusyId] = useState<string | undefined>(undefined)
  const [actionError, setActionError] = useState<string | undefined>(undefined)

  const roomsQuery = useQuery(`rooms:archived=${showArchived}`, () =>
    api.listRooms({ includeArchived: showArchived }),
  )
  const roomTypesQuery = useQuery('room-types:all', () => api.listRoomTypes(true))
  const settingsQuery = useQuery('settings', () => api.getSettings())

  const rooms = roomsQuery.data ?? []
  const roomTypes = roomTypesQuery.data ?? []
  const currency = settingsQuery.data?.currency ?? 'THB'

  const activeRooms = rooms.filter((room) => room.archived_at === null)
  const countByStatus = (status: RoomStatus) =>
    activeRooms.filter((room) => room.status === status).length
  const visibleRooms =
    statusFilter === 'all' ? rooms : rooms.filter((room) => room.status === statusFilter)
  const floors = [...new Set(visibleRooms.map((room) => room.floor))].toSorted((a, b) => a - b)

  const runAction = async (roomId: string, action: () => Promise<unknown>) => {
    if (busyId) return
    setBusyId(roomId)
    setActionError(undefined)
    try {
      await action()
      roomsQuery.reload()
    } catch (caught) {
      setActionError(errorMessage(caught))
    } finally {
      setBusyId(undefined)
    }
  }

  const changeStatus = (room: RoomView, status: RoomStatus) =>
    runAction(room.id, () => api.setRoomStatus(room.id, { status }))

  const toggleArchive = (room: RoomView) =>
    runAction(room.id, () =>
      room.archived_at === null ? api.archiveRoom(room.id) : api.restoreRoom(room.id),
    )

  const openCreate = () => setDialog({ mode: 'create' })

  return (
    <>
      <PageHeader
        title={t`Rooms`}
        description={t`The room board: what is free, occupied, being cleaned or out of order.`}
        action={
          <Button onClick={openCreate}>
            <AddCircleIcon size={16} aria-hidden />
            {t`Add room`}
          </Button>
        }
      />

      <div className="board-toolbar">
        <div className="seg" role="group" aria-label={t`Filter rooms by status`}>
          {STATUS_FILTERS.map((filter) => (
            <button
              key={filter}
              type="button"
              className={statusFilter === filter ? 'active' : undefined}
              aria-pressed={statusFilter === filter}
              onClick={() => setStatusFilter(filter)}
            >
              {filter === 'all' ? t`All` : roomStatusLabel(filter)}
            </button>
          ))}
        </div>
        <label className="checkbox-field">
          <input
            type="checkbox"
            checked={showArchived}
            onChange={(event) => setShowArchived(event.target.checked)}
          />
          <span>{t`Show archived`}</span>
        </label>
      </div>

      {roomsQuery.error && <ErrorState message={roomsQuery.error} onRetry={roomsQuery.reload} />}
      {actionError && (
        <div className="banner banner-bad" role="alert">
          {actionError}
        </div>
      )}

      {!roomsQuery.data && roomsQuery.loading && <p className="loading-note">{t`Loading rooms…`}</p>}

      {roomsQuery.data && (
        <>
          <StatChips>
            <StatChip value={activeRooms.length} label={t`rooms`} />
            <StatChip value={countByStatus('available')} label={t`available`} />
            <StatChip value={countByStatus('occupied')} label={t`occupied`} />
            <StatChip value={countByStatus('cleaning')} label={t`cleaning`} />
            <StatChip value={countByStatus('out_of_order')} label={t`out of order`} />
          </StatChips>

          {visibleRooms.length === 0 ? (
            <EmptyState
              icon={<BedIcon size={18} aria-hidden />}
              title={rooms.length === 0 ? t`No rooms yet` : t`No rooms with this status`}
              hint={
                rooms.length === 0
                  ? t`Add the first room to start tracking availability.`
                  : t`Pick another status filter or clear the filter.`
              }
              action={
                rooms.length === 0 ? (
                  <Button className="mt-3" onClick={openCreate}>
                    <AddCircleIcon size={16} aria-hidden />
                    {t`Add room`}
                  </Button>
                ) : undefined
              }
            />
          ) : (
            floors.map((floor) => {
              const floorRooms = visibleRooms.filter((room) => room.floor === floor)
              return (
                <section key={floor} className="floor-section" aria-label={floorLabel(floor)}>
                  <h2 className="floor-title">
                    {floorLabel(floor)}
                    <span>{plural(floorRooms.length, { one: '# room', other: '# rooms' })}</span>
                  </h2>
                  <div className="room-grid">
                    {floorRooms.map((room) => (
                      <RoomCard
                        key={room.id}
                        room={room}
                        currency={currency}
                        busy={busyId === room.id}
                        onChangeStatus={changeStatus}
                        onEdit={(target) => setDialog({ mode: 'edit', room: target })}
                        onToggleArchive={toggleArchive}
                      />
                    ))}
                  </div>
                </section>
              )
            })
          )}
        </>
      )}

      {dialog?.mode === 'create' && (
        <RoomDialog
          roomTypes={roomTypes}
          onClose={() => setDialog(undefined)}
          onSaved={() => {
            setDialog(undefined)
            roomsQuery.reload()
          }}
        />
      )}
      {dialog?.mode === 'edit' && (
        <RoomDialog
          room={dialog.room}
          roomTypes={roomTypes}
          onClose={() => setDialog(undefined)}
          onSaved={() => {
            setDialog(undefined)
            roomsQuery.reload()
          }}
        />
      )}
    </>
  )
}
