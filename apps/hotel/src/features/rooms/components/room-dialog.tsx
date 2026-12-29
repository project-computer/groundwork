import { useState, type FormEvent } from 'react'
import { plural } from '@lingui/core/macro'
import { useLingui } from '@lingui/react/macro'
import { useApi, type RoomType, type RoomView } from '@/app/api/api-provider'
import { errorMessage } from '@/app/api/use-query'
import { Button } from '@/shared/ui/button'
import { Input } from '@/shared/ui/input'
import { Select } from '@/shared/ui/select'
import { Textarea } from '@/shared/ui/textarea'
import { Field } from '@/shared/ui/patterns/fields'
import { Modal } from '@/shared/ui/patterns/modal'

type RoomDialogProps = {
  /** Present when editing; absent when adding a room. */
  room?: RoomView
  /** Every room type, including archived ones so an edited room keeps its type. */
  roomTypes: RoomType[]
  onClose: () => void
  onSaved: (roomId: string) => void
}

export const RoomDialog = ({ room, roomTypes, onClose, onSaved }: RoomDialogProps) => {
  const api = useApi()
  const { t } = useLingui()

  const selectableTypes = roomTypes.filter(
    (type) => type.archived_at === null || type.id === room?.room_type_id,
  )
  const [roomTypeId, setRoomTypeId] = useState<string>(
    room?.room_type_id ?? selectableTypes[0]?.id ?? '',
  )
  const [number, setNumber] = useState(room?.number ?? '')
  const [floor, setFloor] = useState(String(room?.floor ?? 1))
  const [notes, setNotes] = useState(room?.notes ?? '')
  const [error, setError] = useState<string | undefined>(undefined)
  const [saving, setSaving] = useState(false)

  const hasTypes = selectableTypes.length > 0
  const typeOptions = selectableTypes.map((type) => ({
    value: type.id,
    label:
      type.archived_at === null
        ? `${type.name} · ${plural(type.capacity, { one: '# guest', other: '# guests' })}`
        : `${type.name} (${t`archived`})`,
  }))

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (saving) return
    const parsedFloor = Number(floor)
    if (!Number.isInteger(parsedFloor)) {
      setError(t`Floor must be a whole number.`)
      return
    }
    if (!roomTypeId) {
      setError(t`Choose a room type.`)
      return
    }
    setSaving(true)
    setError(undefined)
    try {
      const body = {
        room_type_id: roomTypeId,
        number: number.trim(),
        floor: parsedFloor,
        notes: notes.trim(),
      }
      const saved = room ? await api.updateRoom(room.id, body) : await api.createRoom(body)
      onSaved(saved.id)
    } catch (caught) {
      setError(errorMessage(caught))
      setSaving(false)
    }
  }

  return (
    <Modal title={room ? t`Edit room` : t`Add room`} onClose={onClose}>
      <form onSubmit={handleSubmit} className="form-grid">
        <Field label={t`Room number`} htmlFor="room-number">
          <Input
            id="room-number"
            value={number}
            onChange={(event) => setNumber(event.target.value)}
            placeholder="101"
            maxLength={20}
            required
            autoComplete="off"
          />
        </Field>
        <Field label={t`Floor`} htmlFor="room-floor">
          <Input
            id="room-floor"
            type="number"
            value={floor}
            onChange={(event) => setFloor(event.target.value)}
            step={1}
            required
          />
        </Field>
        <Field label={t`Room type`} htmlFor="room-type" className="form-span">
          <Select
            id="room-type"
            value={roomTypeId}
            onValueChange={setRoomTypeId}
            options={typeOptions}
            disabled={!hasTypes}
            aria-label={t`Room type`}
          />
        </Field>
        <Field label={t`Notes`} htmlFor="room-notes" className="form-span">
          <Textarea
            id="room-notes"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            rows={3}
            placeholder={t`e.g. Pool view, near the lift`}
          />
        </Field>
        {!hasTypes && (
          <p className="form-hint is-bad form-span">{t`Add a room type before creating a room.`}</p>
        )}
        {error && (
          <p className="form-hint is-bad form-span" role="alert">
            {error}
          </p>
        )}
        <div className="panel-footer form-span">
          <Button variant="outline" onClick={onClose}>
            {t`Cancel`}
          </Button>
          <Button type="submit" disabled={saving || !hasTypes}>
            {saving ? t`Saving…` : room ? t`Save changes` : t`Add room`}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
