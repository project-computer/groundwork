import { useState, type FormEvent } from 'react'
import { useLingui } from '@lingui/react/macro'
import { useApi, type Guest } from '@/app/api/api-provider'
import { errorMessage } from '@/app/api/use-query'
import { Button } from '@/shared/ui/button'
import { Input } from '@/shared/ui/input'
import { Textarea } from '@/shared/ui/textarea'
import { Field } from '@/shared/ui/patterns/fields'
import { Modal } from '@/shared/ui/patterns/modal'

type GuestDialogProps = {
  /** Present when editing; absent when adding a guest. */
  guest?: Guest
  onClose: () => void
  onSaved: (guestId: string) => void
}

export const GuestDialog = ({ guest, onClose, onSaved }: GuestDialogProps) => {
  const api = useApi()
  const { t } = useLingui()

  const [fullName, setFullName] = useState(guest?.full_name ?? '')
  const [phone, setPhone] = useState(guest?.phone ?? '')
  const [email, setEmail] = useState(guest?.email ?? '')
  const [nationality, setNationality] = useState(guest?.nationality ?? '')
  const [notes, setNotes] = useState(guest?.notes ?? '')
  const [error, setError] = useState<string | undefined>(undefined)
  const [saving, setSaving] = useState(false)

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (saving) return
    setSaving(true)
    setError(undefined)
    try {
      const body = {
        full_name: fullName.trim(),
        phone: phone.trim(),
        email: email.trim(),
        nationality: nationality.trim(),
        notes: notes.trim(),
      }
      const saved = guest ? await api.updateGuest(guest.id, body) : await api.createGuest(body)
      onSaved(saved.id)
    } catch (caught) {
      setError(errorMessage(caught))
      setSaving(false)
    }
  }

  return (
    <Modal title={guest ? t`Edit guest` : t`Add guest`} onClose={onClose}>
      <form onSubmit={handleSubmit} className="form-grid">
        <Field label={t`Full name`} htmlFor="guest-name" className="form-span">
          <Input
            id="guest-name"
            value={fullName}
            onChange={(event) => setFullName(event.target.value)}
            placeholder={t`e.g. Somchai Jaidee`}
            required
            autoComplete="off"
          />
        </Field>
        <Field label={t`Phone`} htmlFor="guest-phone">
          <Input
            id="guest-phone"
            type="tel"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            placeholder="08x-xxx-xxxx"
            autoComplete="off"
          />
        </Field>
        <Field label={t`Email`} htmlFor="guest-email">
          <Input
            id="guest-email"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="name@example.com"
            autoComplete="off"
          />
        </Field>
        <Field label={t`Nationality`} htmlFor="guest-nationality" className="form-span">
          <Input
            id="guest-nationality"
            value={nationality}
            onChange={(event) => setNationality(event.target.value)}
            placeholder={t`e.g. Thai`}
            autoComplete="off"
          />
        </Field>
        <Field label={t`Notes`} htmlFor="guest-notes" className="form-span">
          <Textarea
            id="guest-notes"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            rows={3}
            placeholder={t`Preferences, allergies, anything the front desk should know`}
          />
        </Field>
        <p className="form-hint form-span">{t`A guest needs a phone number or an email address.`}</p>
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
            {saving ? t`Saving…` : guest ? t`Save changes` : t`Add guest`}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
