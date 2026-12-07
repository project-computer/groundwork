import { useState, type FormEvent } from 'react'
import { PawPrint } from 'lucide-react'
import { Trans, useLingui } from '@lingui/react/macro'
import { Field } from '@/components/patterns/fields'
import { useClinic } from '@/lib/vet/store'
import { isPinFormat, PIN_MAX_LENGTH } from '@/lib/vet/auth'
import { LanguageToggle } from '@/features/vet/session'

const CURRENCIES = ['THB', 'USD', 'EUR', 'GBP', 'JPY'] as const
const TIMEZONES = ['Asia/Bangkok', 'Asia/Singapore', 'Asia/Tokyo', 'Europe/London', 'America/New_York'] as const

/**
 * First-run setup (issue 0006). A production build with no saved document
 * starts here instead of loading the demo clinic; the submitted document is
 * the authoritative local store. Setup can run only once (`setupComplete`).
 */
export const SetupView = () => {
  const { completeSetup } = useClinic()
  const { t } = useLingui()
  const [clinicName, setClinicName] = useState('')
  const [address, setAddress] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [currency, setCurrency] = useState<string>('THB')
  const [timezone, setTimezone] = useState<string>('Asia/Bangkok')
  const [adminName, setAdminName] = useState('')
  const [username, setUsername] = useState('')
  const [pin, setPin] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const valid =
    clinicName.trim().length > 0 &&
    adminName.trim().length > 0 &&
    username.trim().length > 0 &&
    isPinFormat(pin) &&
    pin === confirm

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setError('')
    if (!clinicName.trim() || !adminName.trim() || !username.trim()) {
      setError(t`Clinic name, administrator name and username are required.`)
      return
    }
    if (!isPinFormat(pin)) {
      setError(t`PIN must be 4–8 digits`)
      return
    }
    if (pin !== confirm) {
      setError(t`PINs do not match`)
      return
    }
    setBusy(true)
    await completeSetup({
      clinic: {
        name: clinicName,
        address,
        phone,
        email,
        currency,
        timezone,
        vatRate: 0.07,
      },
      admin: { name: adminName, username, pin },
    })
    setBusy(false)
  }

  return (
    <div className="lock-screen">
      <form className="lock-card w-full max-w-2xl" onSubmit={submit}>
        <div className="lock-brand">
          <div className="brand-mark">
            <PawPrint size={19} />
          </div>
          <div>
            <strong><Trans>Set up your clinic</Trans></strong>
            <span><Trans>This happens once, on this device.</Trans></span>
          </div>
          <div className="ml-auto">
            <LanguageToggle />
          </div>
        </div>

        <p className="lock-hint">
          <Trans>
            Start with your clinic identity and the first administrator. All staff sign in with a
            PIN; you can add the rest of the team afterwards.
          </Trans>
        </p>

        <div className="form-grid">
          <Field label={t`Clinic name`} htmlFor="setup-clinic-name" className="sm:col-span-2">
            <input
              id="setup-clinic-name"
              value={clinicName}
              onChange={(e) => setClinicName(e.target.value)}
              placeholder={t`e.g. Baan Sathorn Animal Clinic`}
              autoComplete="organization"
              autoFocus
            />
          </Field>
          <Field label={t`Address`} htmlFor="setup-address" className="sm:col-span-2">
            <input
              id="setup-address"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              autoComplete="street-address"
            />
          </Field>
          <Field label={t`Phone`} htmlFor="setup-phone">
            <input
              id="setup-phone"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              inputMode="tel"
              autoComplete="tel"
            />
          </Field>
          <Field label={t`Email`} htmlFor="setup-email">
            <input
              id="setup-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
            />
          </Field>
          <Field label={t`Currency`} htmlFor="setup-currency">
            <select id="setup-currency" value={currency} onChange={(e) => setCurrency(e.target.value)}>
              {CURRENCIES.map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t`Timezone`} htmlFor="setup-timezone">
            <select id="setup-timezone" value={timezone} onChange={(e) => setTimezone(e.target.value)}>
              {TIMEZONES.map((zone) => (
                <option key={zone} value={zone}>
                  {zone}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <div className="form-grid">
          <Field label={t`Administrator name`} htmlFor="setup-admin-name">
            <input
              id="setup-admin-name"
              value={adminName}
              onChange={(e) => setAdminName(e.target.value)}
              autoComplete="name"
            />
          </Field>
          <Field label={t`Username`} htmlFor="setup-username">
            <input
              id="setup-username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
            />
          </Field>
          <Field label={t`PIN (4–8 digits)`} htmlFor="setup-pin">
            <input
              id="setup-pin"
              type="password"
              inputMode="numeric"
              maxLength={PIN_MAX_LENGTH}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
              autoComplete="new-password"
            />
          </Field>
          <Field label={t`Confirm PIN`} htmlFor="setup-pin-confirm">
            <input
              id="setup-pin-confirm"
              type="password"
              inputMode="numeric"
              maxLength={PIN_MAX_LENGTH}
              value={confirm}
              onChange={(e) => setConfirm(e.target.value.replace(/\D/g, ''))}
              autoComplete="new-password"
            />
          </Field>
        </div>

        {error && (
          <p className="lock-error" role="alert">
            {error}
          </p>
        )}

        <button className="button primary" type="submit" disabled={busy || !valid}>
          {busy ? t`Setting up…` : t`Create clinic`}
        </button>
      </form>
    </div>
  )
}
