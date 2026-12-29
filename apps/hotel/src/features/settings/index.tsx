import { useState, type FormEvent } from 'react'
import { useLingui } from '@lingui/react/macro'
import { DownloadIcon } from '@solar-icons/react/linear/download'
import { useApi, type HotelSettings } from '@/app/api/api-provider'
import { errorMessage, useQuery } from '@/app/api/use-query'
import { CURRENCIES, todayKey } from '@/shared/lib/format'
import { Button } from '@/shared/ui/button'
import { Input } from '@/shared/ui/input'
import { Select } from '@/shared/ui/select'
import { Textarea } from '@/shared/ui/textarea'
import { ErrorState, Field, PageHeader, Panel } from '@/shared/ui/patterns/fields'

const SettingsForm = ({
  settings,
  onSaved,
}: {
  settings: HotelSettings
  onSaved: (updated: HotelSettings) => void
}) => {
  const api = useApi()
  const { t } = useLingui()

  const [name, setName] = useState(settings.name)
  const [address, setAddress] = useState(settings.address)
  const [phone, setPhone] = useState(settings.phone)
  const [email, setEmail] = useState(settings.email)
  const [currency, setCurrency] = useState(settings.currency)
  const [checkInTime, setCheckInTime] = useState(settings.check_in_time)
  const [checkOutTime, setCheckOutTime] = useState(settings.check_out_time)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)
  const [saved, setSaved] = useState(false)

  // Keep a stored code that is not in the shortlist selectable, so opening
  // the form never silently changes the hotel's currency.
  const currencyChoices = (CURRENCIES as readonly string[]).includes(settings.currency)
    ? [...CURRENCIES]
    : [settings.currency, ...CURRENCIES]
  const currencyOptions = currencyChoices.map((code) => ({ value: code, label: code }))

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (saving) return
    setSaving(true)
    setError(undefined)
    setSaved(false)
    try {
      const updated = await api.updateSettings({
        name: name.trim(),
        address: address.trim(),
        phone: phone.trim(),
        email: email.trim(),
        currency,
        check_in_time: checkInTime,
        check_out_time: checkOutTime,
      })
      onSaved(updated)
      setSaved(true)
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Panel
      title={t`Hotel profile`}
      description={t`Shown across the workspace and in exports. Times are local to the hotel.`}
    >
      <form onSubmit={handleSubmit} className="form-grid">
        <Field label={t`Hotel name`} htmlFor="settings-name" className="form-span">
          <Input
            id="settings-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
            autoComplete="off"
          />
        </Field>
        <Field label={t`Address`} htmlFor="settings-address" className="form-span">
          <Textarea
            id="settings-address"
            value={address}
            onChange={(event) => setAddress(event.target.value)}
            rows={2}
            autoComplete="off"
          />
        </Field>
        <Field label={t`Phone`} htmlFor="settings-phone">
          <Input
            id="settings-phone"
            type="tel"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            autoComplete="off"
          />
        </Field>
        <Field label={t`Email`} htmlFor="settings-email">
          <Input
            id="settings-email"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            autoComplete="off"
          />
        </Field>
        <Field label={t`Currency`} htmlFor="settings-currency">
          <Select
            id="settings-currency"
            value={currency}
            onValueChange={setCurrency}
            options={currencyOptions}
            aria-label={t`Currency`}
          />
        </Field>
        <div className="form-grid form-grid-pair">
          <Field label={t`Check-in time`} htmlFor="settings-check-in">
            <Input
              id="settings-check-in"
              type="time"
              value={checkInTime}
              onChange={(event) => setCheckInTime(event.target.value)}
              required
            />
          </Field>
          <Field label={t`Check-out time`} htmlFor="settings-check-out">
            <Input
              id="settings-check-out"
              type="time"
              value={checkOutTime}
              onChange={(event) => setCheckOutTime(event.target.value)}
              required
            />
          </Field>
        </div>
        {error && (
          <p className="form-hint is-bad form-span" role="alert">
            {error}
          </p>
        )}
        <div className="panel-footer form-span">
          {saved && (
            <span className="saved-note" role="status">
              {t`Hotel settings saved.`}
            </span>
          )}
          <Button type="submit" disabled={saving}>
            {saving ? t`Saving…` : t`Save settings`}
          </Button>
        </div>
      </form>
    </Panel>
  )
}

/** One-way JSON download of every hotel record. Backup & restore is a later layer. */
const ExportPanel = () => {
  const api = useApi()
  const { t } = useLingui()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)
  const [downloaded, setDownloaded] = useState<string | undefined>(undefined)

  const download = async () => {
    if (busy) return
    setBusy(true)
    setError(undefined)
    setDownloaded(undefined)
    try {
      const data = await api.exportData()
      const fileName = `hotel-export-${todayKey()}.json`
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = fileName
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
      setDownloaded(fileName)
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Panel
      title={t`Export`}
      description={t`Download a JSON file with the hotel settings, room types, rooms, guests and bookings.`}
      action={
        <Button variant="outline" size="sm" disabled={busy} onClick={() => void download()}>
          <DownloadIcon size={15} aria-hidden />
          {busy ? t`Exporting…` : t`Download JSON`}
        </Button>
      }
    >
      {downloaded && (
        <p className="form-hint" role="status">
          {t`Downloaded ${downloaded}. Keep it somewhere safe.`}
        </p>
      )}
      {error && (
        <p className="form-hint is-bad" role="alert">
          {error}
        </p>
      )}
    </Panel>
  )
}

export const SettingsView = ({
  onHotelNameChange,
}: {
  onHotelNameChange?: (name: string) => void
}) => {
  const api = useApi()
  const { t } = useLingui()
  const settingsQuery = useQuery('settings', () => api.getSettings())

  return (
    <>
      <PageHeader
        title={t`Settings`}
        description={t`Hotel profile, currency and check-in times, plus a copy of your data.`}
      />
      {settingsQuery.error && (
        <ErrorState message={settingsQuery.error} onRetry={settingsQuery.reload} />
      )}
      {!settingsQuery.data && !settingsQuery.error && (
        <p className="loading-note">{t`Loading settings…`}</p>
      )}
      {settingsQuery.data && (
        <SettingsForm
          settings={settingsQuery.data}
          onSaved={(updated) => {
            onHotelNameChange?.(updated.name)
            settingsQuery.reload()
          }}
        />
      )}
      <ExportPanel />
    </>
  )
}
