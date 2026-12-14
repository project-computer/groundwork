import { useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { usePharmacy } from '@/app/store/pharmacy-store'
import { PAYMENT_METHODS, type PaymentMethod } from '@/shared/domain/pharmacy-document'
import { paymentMethodLabel } from '@/shared/lib/format'
import { Button } from '@/shared/ui/button'
import { Panel } from '@/shared/ui/patterns/fields'
import { Switch } from '@/shared/ui/switch'

/**
 * Which payment methods the counter offers. The choice is part of the
 * pharmacy record, and the reducer refuses a payment with a method that is
 * turned off.
 */
export const PaymentMethodsPanel = () => {
  const { data, dispatch } = usePharmacy()
  const { t } = useLingui()
  const [draft, setDraft] = useState<PaymentMethod[]>(data.pharmacy.paymentMethods ?? [...PAYMENT_METHODS])

  const toggle = (method: PaymentMethod) =>
    setDraft((current) => (current.includes(method) ? current.filter((row) => row !== method) : [...current, method]))

  return (
    <Panel title={t`Payment methods`} description={t`What the counter can take. At least one method stays on.`}>
      <ul className="flex flex-col">
        {PAYMENT_METHODS.map((method) => (
          <li key={method} className="flex items-center justify-between gap-3 border-b border-border py-2 last:border-b-0">
            <span className="text-sm">{paymentMethodLabel[method]}</span>
            <Switch checked={draft.includes(method)} onCheckedChange={() => toggle(method)} aria-label={paymentMethodLabel[method]} />
          </li>
        ))}
      </ul>
      <div className="data-actions">
        <Button type="button" onClick={() => dispatch({ type: 'pharmacyUpdate', patch: { paymentMethods: draft } })} disabled={draft.length === 0} data-testid="save-payment-methods">
          <Trans>Save payment methods</Trans>
        </Button>
        {draft.length === 0 && (
          <span className="form-hint is-bad" role="alert">
            <Trans>Keep at least one method.</Trans>
          </span>
        )}
      </div>
    </Panel>
  )
}
