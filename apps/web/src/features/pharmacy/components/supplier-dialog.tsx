import { useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { usePharmacy } from '@/app/store/pharmacy-store'
import type { Supplier } from '@/shared/domain/pharmacy-document'
import { Button } from '@/shared/ui/button'
import { Input } from '@/shared/ui/input'
import { Field } from '@/shared/ui/patterns/fields'
import { Modal } from '@/shared/ui/patterns/modal'

interface SupplierDialogProps {
  supplier?: Supplier
  onClose: () => void
}

/** Create or edit a supplier. The store rejects a duplicate name. */
export const SupplierDialog = ({ supplier, onClose }: SupplierDialogProps) => {
  const { dispatch } = usePharmacy()
  const { t } = useLingui()
  const [name, setName] = useState(supplier?.name ?? '')
  const [phone, setPhone] = useState(supplier?.phone ?? '')
  const [email, setEmail] = useState(supplier?.email ?? '')
  const [address, setAddress] = useState(supplier?.address ?? '')
  const [error, setError] = useState<string | null>(null)

  const submit = () => {
    if (!name.trim()) {
      setError(t`Give the supplier a name.`)
      document.getElementById('supplier-name')?.focus()
      return
    }
    const payload = { name: name.trim(), phone: phone.trim() || undefined, email: email.trim() || undefined, address: address.trim() || undefined }
    if (supplier) {
      dispatch({ type: 'supplierUpdate', id: supplier.id, patch: payload })
    } else {
      dispatch({ type: 'supplierCreate', supplier: payload })
    }
    onClose()
  }

  return (
    <Modal title={supplier ? <Trans>Edit supplier</Trans> : <Trans>Add supplier</Trans>} subtitle={<Trans>Who the store buys stock from.</Trans>} onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        <div className="form-grid">
          <Field label={t`Supplier name`} htmlFor="supplier-name">
            <Input id="supplier-name" name="supplier-name" autoComplete="organization" value={name} onChange={(event) => setName(event.target.value)} />
          </Field>
          <Field label={t`Phone`} htmlFor="supplier-phone">
            <Input id="supplier-phone" name="supplier-phone" type="tel" autoComplete="tel" value={phone} onChange={(event) => setPhone(event.target.value)} />
          </Field>
          <Field label={t`Email`} htmlFor="supplier-email">
            <Input id="supplier-email" name="supplier-email" type="email" autoComplete="email" spellCheck={false} value={email} onChange={(event) => setEmail(event.target.value)} />
          </Field>
          <Field label={t`Address`} htmlFor="supplier-address">
            <Input id="supplier-address" name="supplier-address" autoComplete="street-address" value={address} onChange={(event) => setAddress(event.target.value)} />
          </Field>
        </div>
        {error && (
          <p className="form-hint is-bad" role="alert">
            {error}
          </p>
        )}
        <div className="panel-footer">
          <Button variant="outline" type="button" onClick={onClose}>
            <Trans>Cancel</Trans>
          </Button>
          <Button type="submit">{supplier ? <Trans>Save changes</Trans> : <Trans>Add supplier</Trans>}</Button>
        </div>
      </form>
    </Modal>
  )
}
