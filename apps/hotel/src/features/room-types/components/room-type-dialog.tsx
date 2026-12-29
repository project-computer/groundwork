import { useState, type FormEvent } from 'react'
import { useLingui } from '@lingui/react/macro'
import { useApi, type RoomType } from '@/app/api/api-provider'
import { errorMessage } from '@/app/api/use-query'
import { parseMoney, toMajorInput } from '@/shared/lib/format'
import { Button } from '@/shared/ui/button'
import { Input } from '@/shared/ui/input'
import { Textarea } from '@/shared/ui/textarea'
import { Field } from '@/shared/ui/patterns/fields'
import { Modal } from '@/shared/ui/patterns/modal'

type RoomTypeDialogProps = {
  /** Present when editing; absent when adding a room type. */
  roomType?: RoomType
  currency: string
  onClose: () => void
  onSaved: (roomTypeId: string) => void
}

export const RoomTypeDialog = ({ roomType, currency, onClose, onSaved }: RoomTypeDialogProps) => {
  const api = useApi()
  const { t } = useLingui()

  const [name, setName] = useState(roomType?.name ?? '')
  const [description, setDescription] = useState(roomType?.description ?? '')
  const [capacity, setCapacity] = useState(String(roomType?.capacity ?? 2))
  const [baseRateInput, setBaseRateInput] = useState(
    roomType ? toMajorInput(roomType.base_rate) : '',
  )
  const [amenitiesInput, setAmenitiesInput] = useState(roomType?.amenities.join(', ') ?? '')
  const [error, setError] = useState<string | undefined>(undefined)
  const [saving, setSaving] = useState(false)

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (saving) return
    const parsedCapacity = Number(capacity)
    if (!Number.isInteger(parsedCapacity) || parsedCapacity < 1) {
      setError(t`Capacity must be a whole number of at least 1.`)
      return
    }
    const baseRate = parseMoney(baseRateInput)
    if (baseRate === null) {
      setError(t`Enter the nightly rate as a number, for example 1500 or 1500.50.`)
      return
    }
    const amenities = amenitiesInput
      .split(',')
      .map((item) => item.trim())
      .filter((item) => item.length > 0)

    setSaving(true)
    setError(undefined)
    try {
      const body = {
        name: name.trim(),
        description: description.trim(),
        capacity: parsedCapacity,
        base_rate: baseRate,
        amenities,
      }
      const saved = roomType
        ? await api.updateRoomType(roomType.id, body)
        : await api.createRoomType(body)
      onSaved(saved.id)
    } catch (caught) {
      setError(errorMessage(caught))
      setSaving(false)
    }
  }

  return (
    <Modal title={roomType ? t`Edit room type` : t`Add room type`} onClose={onClose}>
      <form onSubmit={handleSubmit} className="form-grid">
        <Field label={t`Name`} htmlFor="room-type-name" className="form-span">
          <Input
            id="room-type-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={t`e.g. Deluxe double`}
            required
            autoComplete="off"
          />
        </Field>
        <Field label={t`Capacity (guests)`} htmlFor="room-type-capacity">
          <Input
            id="room-type-capacity"
            type="number"
            min={1}
            max={20}
            step={1}
            value={capacity}
            onChange={(event) => setCapacity(event.target.value)}
            required
          />
        </Field>
        <Field label={t`Base rate per night (${currency})`} htmlFor="room-type-rate">
          <Input
            id="room-type-rate"
            inputMode="decimal"
            value={baseRateInput}
            onChange={(event) => setBaseRateInput(event.target.value)}
            placeholder="1500.00"
            required
            autoComplete="off"
          />
        </Field>
        <Field label={t`Description`} htmlFor="room-type-description" className="form-span">
          <Textarea
            id="room-type-description"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            rows={2}
            placeholder={t`e.g. Garden wing, king bed`}
          />
        </Field>
        <Field label={t`Amenities (comma-separated)`} htmlFor="room-type-amenities" className="form-span">
          <Input
            id="room-type-amenities"
            value={amenitiesInput}
            onChange={(event) => setAmenitiesInput(event.target.value)}
            placeholder={t`Wi-Fi, Air conditioning, Breakfast`}
            autoComplete="off"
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
          <Button type="submit" disabled={saving}>
            {saving ? t`Saving…` : roomType ? t`Save changes` : t`Add room type`}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
