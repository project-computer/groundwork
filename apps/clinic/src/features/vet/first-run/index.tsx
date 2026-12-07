import { useState } from 'react'
import { PawPrintIcon } from '@solar-icons/react/linear/paw-print'
import { Trans, useLingui } from '@lingui/react/macro'
import { Field } from '@/components/patterns/fields'
import { useClinic } from '@/lib/vet/store'

/**
 * First run (issue 0006): the only thing the clinic must provide before the
 * app is usable is its own identity — name, contact, address. Everything
 * else keeps a working default and is editable later in Settings.
 */
export const FirstRun = () => {
  const { dispatch } = useClinic()
  const { t } = useLingui()
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [address, setAddress] = useState('')
  const [error, setError] = useState<string | null>(null)

  const start = () => {
    if (!name.trim()) {
      setError(t`Give the clinic a name to continue.`)
      return
    }
    dispatch({
      type: 'clinicUpdate',
      patch: { name: name.trim(), phone: phone.trim(), address: address.trim(), setupComplete: true },
    })
  }

  return (
    <div className="boot-screen first-run" role="main">
      <form
        className="first-run-card"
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
        <Field label={t`Clinic name`} htmlFor="first-run-name">
          <input
            id="first-run-name"
            className="input"
            value={name}
            autoFocus
            onChange={(event) => setName(event.target.value)}
            placeholder={t`e.g. Baan Sathorn Animal Clinic`}
          />
        </Field>
        <Field label={t`Phone`} htmlFor="first-run-phone">
          <input id="first-run-phone" className="input" value={phone} onChange={(event) => setPhone(event.target.value)} />
        </Field>
        <Field label={t`Address`} htmlFor="first-run-address">
          <input id="first-run-address" className="input" value={address} onChange={(event) => setAddress(event.target.value)} />
        </Field>
        {error && (
          <p className="form-hint is-bad" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="button primary" data-testid="first-run-start" onClick={start}>
          <Trans>Open workspace</Trans>
        </button>
      </form>
    </div>
  )
}
