import { useState } from 'react'
import { PawPrintIcon } from '@solar-icons/react/linear/paw-print'
import { Trans, useLingui } from '@lingui/react/macro'
import { Field } from '@/shared/ui/patterns/fields'
import { Button } from '@/shared/ui/button'
import { Input } from '@/shared/ui/input'
import { useClinic } from '@/app/store/store'
import { prefersFinePointer } from '@/shared/lib/utils'

/**
 * First run (issue 0006): the only thing the clinic must provide before the
 * app is usable is its own identity — name, contact, address. Everything
 * else keeps a working default and is editable later in Settings.
 */
export const Onboarding = () => {
  const { dispatch } = useClinic()
  const { t } = useLingui()
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [address, setAddress] = useState('')
  const [error, setError] = useState<string | null>(null)

  const start = () => {
    if (!name.trim()) {
      setError(t`Give the clinic a name to continue.`)
      document.getElementById('onboarding-name')?.focus()
      return
    }
    dispatch({
      type: 'clinicUpdate',
      patch: { name: name.trim(), phone: phone.trim(), address: address.trim(), setupComplete: true },
    })
  }

  return (
    <div className="boot-screen onboarding" role="main">
      <form
        className="onboarding-card"
        onSubmit={(event) => {
          event.preventDefault()
          start()
        }}
      >
        <div className="brand-mark" aria-hidden>
          <PawPrintIcon size={20} />
        </div>
        <h1 className="text-lg font-semibold">
          <Trans>Welcome to VetCare</Trans>
        </h1>
        <p className="text-sm text-muted-foreground">
          <Trans>Name your clinic to open the workspace. You can change this later in Settings.</Trans>
        </p>
        <Field label={t`Clinic name`} htmlFor="onboarding-name">
          <Input
            id="onboarding-name"
            name="clinic-name"
            autoComplete="organization"
            value={name}
            autoFocus={prefersFinePointer()}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? 'onboarding-error' : undefined}
            onChange={(event) => setName(event.target.value)}
            placeholder={t`e.g. Baan Sathorn Animal Clinic`}
          />
        </Field>
        <Field label={t`Phone`} htmlFor="onboarding-phone">
          <Input id="onboarding-phone" name="clinic-phone" type="tel" autoComplete="tel" value={phone} onChange={(event) => setPhone(event.target.value)} />
        </Field>
        <Field label={t`Address`} htmlFor="onboarding-address">
          <Input id="onboarding-address" name="clinic-address" autoComplete="street-address" value={address} onChange={(event) => setAddress(event.target.value)} />
        </Field>
        {error && (
          <p id="onboarding-error" className="form-hint is-bad" role="alert">
            {error}
          </p>
        )}
        <Button type="submit" data-testid="onboarding-start">
          <Trans>Open workspace</Trans>
        </Button>
        <div className="onboarding-notes">
          <span>
            <Trans>Works offline</Trans>
          </span>
          <span>
            <Trans>Data stays on this computer</Trans>
          </span>
          <span>
            <Trans>English & Thai</Trans>
          </span>
        </div>
      </form>
    </div>
  )
}
