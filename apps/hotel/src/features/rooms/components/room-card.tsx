import { plural } from '@lingui/core/macro'
import { useLingui } from '@lingui/react/macro'
import type { RoomStatus, RoomView } from '@/app/api/api-provider'
import { formatDate, formatMoney } from '@/shared/lib/format'
import {
  MANUAL_ROOM_TARGETS,
  markRoomLabel,
  roomStatusLabel,
  roomStatusTone,
} from '@/shared/lib/labels'
import { Button } from '@/shared/ui/button'
import { Pill } from '@/shared/ui/patterns/fields'

type RoomCardProps = {
  room: RoomView
  currency: string
  busy: boolean
  onChangeStatus: (room: RoomView, status: RoomStatus) => void
  onEdit: (room: RoomView) => void
  onToggleArchive: (room: RoomView) => void
}

/** One room on the board: identity, current guest and the actions staff take. */
export const RoomCard = ({
  room,
  currency,
  busy,
  onChangeStatus,
  onEdit,
  onToggleArchive,
}: RoomCardProps) => {
  const { t } = useLingui()
  const archived = room.archived_at !== null
  // Manual targets exclude `occupied` (owned by check-in / check-out) and the
  // status the room already has.
  const manualTargets = MANUAL_ROOM_TARGETS.filter((target) => target !== room.status)

  return (
    <article
      className={`room-card room-card-${archived ? 'archived' : room.status}`}
      aria-label={t`Room ${room.number}`}
    >
      <header className="room-card-head">
        <strong className="room-number">{room.number}</strong>
        {archived ? (
          <Pill tone="muted">{t`Archived`}</Pill>
        ) : (
          <Pill tone={roomStatusTone[room.status]} dot>
            {roomStatusLabel(room.status)}
          </Pill>
        )}
      </header>
      <p className="room-meta">
        {room.room_type_name} · {plural(room.room_type_capacity, { one: '# guest', other: '# guests' })} ·{' '}
        {formatMoney(room.base_rate, currency)}
        {t` / night`}
      </p>
      {room.status === 'occupied' && room.current_guest_name && (
        <p className="room-guest">
          {t`${room.current_guest_name} until ${formatDate(room.current_check_out_date ?? '')}`}
        </p>
      )}
      {room.notes && <p className="room-notes">{room.notes}</p>}
      {!archived && (
        <div className="room-actions">
          {room.status !== 'occupied' &&
            manualTargets.map((target) => (
              <Button
                key={target}
                size="xs"
                variant="outline"
                disabled={busy}
                onClick={() => onChangeStatus(room, target)}
              >
                {markRoomLabel(target)}
              </Button>
            ))}
          <Button size="xs" variant="outline" disabled={busy} onClick={() => onEdit(room)}>
            {t`Edit`}
          </Button>
          <Button size="xs" variant="ghost" disabled={busy} onClick={() => onToggleArchive(room)}>
            {t`Archive`}
          </Button>
        </div>
      )}
      {archived && (
        <div className="room-actions">
          <Button size="xs" variant="outline" disabled={busy} onClick={() => onToggleArchive(room)}>
            {t`Restore`}
          </Button>
        </div>
      )}
    </article>
  )
}
