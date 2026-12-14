import { useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { usePharmacy } from '@/app/store/pharmacy-store'
import { Button } from '@/shared/ui/button'
import { Input } from '@/shared/ui/input'
import { Field, Panel } from '@/shared/ui/patterns/fields'

/**
 * The pharmacy's printed identity (BUG-22): the name, phone and address on
 * every receipt, and the currency its money is formatted in. A pharmacy
 * created in the web build starts unnamed, which used to print a blank
 * receipt header; these fields write the same `pharmacyUpdate` the license
 * profile and payment methods use.
 */
export const PharmacyIdentityPanel = () => {
  const { data, dispatch } = usePharmacy()
  const { t } = useLingui()
  const [name, setName] = useState(data.pharmacy.name)
  const [phone, setPhone] = useState(data.pharmacy.phone ?? '')
  const [address, setAddress] = useState(data.pharmacy.address ?? '')
  const [currency, setCurrency] = useState(data.pharmacy.currency)

  const save = () =>
    dispatch({
      type: 'pharmacyUpdate',
      patch: {
        name: name.trim(),
        phone: phone.trim() || undefined,
        address: address.trim() || undefined,
        currency: currency.trim().toUpperCase() || data.pharmacy.currency,
      },
    })

  return (
    <Panel title={t`Pharmacy details`} description={t`The name and contact printed on receipts, and the currency amounts are shown in.`}>
      <div className="form-grid">
        <Field label={t`Pharmacy name`} htmlFor="pharmacy-name">
          <Input id="pharmacy-name" name="pharmacy-name" autoComplete="organization" value={name} onChange={(event) => setName(event.target.value)} />
        </Field>
        <Field label={t`Phone`} htmlFor="pharmacy-phone">
          <Input id="pharmacy-phone" name="pharmacy-phone" type="tel" autoComplete="tel" value={phone} onChange={(event) => setPhone(event.target.value)} />
        </Field>
        <Field label={t`Address`} htmlFor="pharmacy-address">
          <Input id="pharmacy-address" name="pharmacy-address" autoComplete="street-address" value={address} onChange={(event) => setAddress(event.target.value)} />
        </Field>
        <Field label={t`Currency`} htmlFor="pharmacy-currency">
          <Input id="pharmacy-currency" name="pharmacy-currency" autoComplete="off" maxLength={5} value={currency} onChange={(event) => setCurrency(event.target.value)} />
        </Field>
      </div>
      <div className="data-actions">
        <Button type="button" onClick={save} data-testid="save-pharmacy-identity">
          <Trans>Save pharmacy details</Trans>
        </Button>
      </div>
    </Panel>
  )
}
