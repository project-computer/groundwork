import { useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { Printer2Icon } from '@solar-icons/react/linear/printer-2'
import { usePharmacy } from '@/app/store/pharmacy-store'
import { useClinic } from '@/app/store/store'
import { saleOutstandingMinor, salePaidMinor, salePaymentStatus, saleRefundedMinor, saleSubtotalMinor } from '@/shared/domain/billing'
import { PAYMENT_METHODS, type PaymentMethod, type Sale } from '@/shared/domain/pharmacy-document'
import { formatDate, formatMoney, formatTime, paymentMethodLabel, saleStatusLabel } from '@/shared/lib/format'
import { Button } from '@/shared/ui/button'
import { DataTable } from '@/shared/ui/patterns/data-table'
import { Field, Pill } from '@/shared/ui/patterns/fields'
import { Modal } from '@/shared/ui/patterns/modal'
import { Input } from '@/shared/ui/input'
import { Select } from '@/shared/ui/select'
import { Switch } from '@/shared/ui/switch'
import { usePharmacySubmit } from './use-pharmacy-submit'

/**
 * One sale, from every entry point: the receipt, taking payment on an open
 * bill, refunding a paid one (money and stock are separate choices) and
 * voiding an unpaid one. Nothing here edits a completed sale in place.
 */

export const BillStatusPill = ({ sale }: { sale: Sale }) => (
  <Pill tone={sale.status === 'paid' ? 'ok' : sale.status === 'open' ? 'info' : 'muted'} dot>
    {saleStatusLabel[sale.status]}
  </Pill>
)

export const PaymentStatusPill = ({ sale }: { sale: Sale }) => {
  const { data } = usePharmacy()
  const status = salePaymentStatus(sale, data.refunds)
  return (
    <Pill tone={status === 'paid' ? 'ok' : status === 'refunded' ? 'bad' : status === 'partial' ? 'info' : 'warn'} dot>
      {status === 'paid' ? <Trans>Paid</Trans> : status === 'partial' ? <Trans>Partially paid</Trans> : status === 'refunded' ? <Trans>Refunded</Trans> : <Trans>Unpaid</Trans>}
    </Pill>
  )
}

interface SettleDialogProps {
  sale: Sale
  onClose: () => void
}

/** Takes the payment for an open bill. The amount is the recorded total. */
const SettleDialog = ({ sale, onClose }: SettleDialogProps) => {
  const { data } = usePharmacy()
  const { t } = useLingui()
  const enabledMethods = data.pharmacy.paymentMethods ?? PAYMENT_METHODS
  const [method, setMethod] = useState<PaymentMethod>(enabledMethods[0] ?? 'cash')
  const [reference, setReference] = useState('')
  // The dialog closes only when the reducer accepted the payment (BUG-04).
  const { submit, error } = usePharmacySubmit(onClose)

  return (
    <Modal title={<Trans>Take payment</Trans>} subtitle={`${sale.number} · ${formatMoney(sale.totalMinor, data.pharmacy.currency)}`} onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          submit({ type: 'saleSettle', saleId: sale.id, payment: { method, reference } })
        }}
      >
        <div className="form-grid">
          <Field label={t`Payment method`} htmlFor="settle-method">
            <Select id="settle-method" name="settle-method" value={method} onValueChange={setMethod} options={enabledMethods.map((value) => ({ value, label: paymentMethodLabel[value] }))} />
          </Field>
          <Field label={t`Reference (optional)`} htmlFor="settle-reference">
            <Input id="settle-reference" name="settle-reference" autoComplete="off" value={reference} onChange={(event) => setReference(event.target.value)} />
          </Field>
        </div>
        <p className="form-hint">
          <Trans>The payment is recorded once the amount is received. A QR code on screen is not proof of payment.</Trans>
        </p>
        {error && (
          <p className="form-hint is-bad" role="alert">
            {error}
          </p>
        )}
        <div className="panel-footer">
          <Button variant="outline" type="button" onClick={onClose}>
            <Trans>Cancel</Trans>
          </Button>
          <Button type="submit">
            <Trans>Confirm payment</Trans>
          </Button>
        </div>
      </form>
    </Modal>
  )
}

/** Refunds money; returning the stock is a separate, explicit choice. */
const RefundDialog = ({ sale, onClose }: { sale: Sale; onClose: () => void }) => {
  const { data } = usePharmacy()
  const { t } = useLingui()
  const remaining = sale.totalMinor - saleRefundedMinor(data.refunds, sale.id)
  const already = saleRefundedMinor(data.refunds, sale.id)
  const [amount, setAmount] = useState((remaining / 100).toFixed(2))
  const [reason, setReason] = useState('')
  const [restock, setRestock] = useState(false)
  const amountMinor = Math.round(Number(amount || '0') * 100)
  const canRestock = amountMinor === remaining && already === 0
  // An empty reason is refused by the reducer: the dialog stays open with
  // the typed amount intact and says why (BUG-04).
  const { submit, error } = usePharmacySubmit(onClose)

  return (
    <Modal title={<Trans>Refund</Trans>} subtitle={`${sale.number} · ${formatMoney(remaining, data.pharmacy.currency)} ${t`remaining`}`} onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          submit({ type: 'saleRefund', saleId: sale.id, amountMinor, reason, restock: restock && canRestock })
        }}
      >
        <div className="form-grid">
          <Field label={t`Refund amount`} htmlFor="refund-amount">
            <Input id="refund-amount" name="refund-amount" type="number" min="0" step="0.01" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} />
          </Field>
          <Field label={t`Reason`} htmlFor="refund-reason">
            <Input id="refund-reason" name="refund-reason" autoComplete="off" value={reason} onChange={(event) => setReason(event.target.value)} />
          </Field>
        </div>
        <div className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2">
          <div>
            <strong className="text-sm">
              <Trans>Return the items to sellable stock</Trans>
            </strong>
            <p className="text-xs text-muted-foreground">
              {canRestock ? <Trans>Only after they are inspected.</Trans> : already > 0 ? <Trans>Stock can only be returned once, with a single full refund.</Trans> : <Trans>Only a full refund of the sale can return stock.</Trans>}
            </p>
          </div>
          <Switch checked={restock && canRestock} onCheckedChange={setRestock} disabled={!canRestock} aria-label={t`Return the items to sellable stock`} />
        </div>
        <p className="form-hint">
          <Trans>The money is refunded whether or not the stock comes back. The original sale is never deleted.</Trans>
        </p>
        {error && (
          <p className="form-hint is-bad" role="alert">
            {error}
          </p>
        )}
        <div className="panel-footer">
          <Button variant="outline" type="button" onClick={onClose}>
            <Trans>Cancel</Trans>
          </Button>
          <Button variant="destructive" type="submit">
            <Trans>Record refund</Trans>
          </Button>
        </div>
      </form>
    </Modal>
  )
}

/** Voids an unpaid bill; a paid sale is corrected with a refund. */
const CancelDialog = ({ sale, onClose }: { sale: Sale; onClose: () => void }) => {
  const { t } = useLingui()
  const [reason, setReason] = useState('')
  const { submit, error } = usePharmacySubmit(onClose)

  return (
    <Modal title={<Trans>Cancel bill</Trans>} subtitle={sale.number} onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          submit({ type: 'saleCancel', saleId: sale.id, reason })
        }}
      >
        <Field label={t`Reason`} htmlFor="cancel-reason">
          <Input id="cancel-reason" name="cancel-reason" autoComplete="off" value={reason} onChange={(event) => setReason(event.target.value)} />
        </Field>
        <p className="form-hint">
          <Trans>The bill stays in the records as voided. Nothing is deleted.</Trans>
        </p>
        {error && (
          <p className="form-hint is-bad" role="alert">
            {error}
          </p>
        )}
        <div className="panel-footer">
          <Button variant="outline" type="button" onClick={onClose}>
            <Trans>Keep the bill</Trans>
          </Button>
          <Button variant="destructive" type="submit">
            <Trans>Void the bill</Trans>
          </Button>
        </div>
      </form>
    </Modal>
  )
}

interface SaleDetailDialogProps {
  sale: Sale
  onClose: () => void
}

/** The receipt and every action allowed on a sale, in one place. */
export const SaleDetailDialog = ({ sale, onClose }: SaleDetailDialogProps) => {
  const { data } = usePharmacy()
  const { data: clinicData } = useClinic()
  const { t } = useLingui()
  // A web-created pharmacy may never have been given a name (BUG-22): the
  // receipt header falls back to the clinic's name, then to a plain label.
  const pharmacyName = data.pharmacy.name.trim() || clinicData.clinic.name || t`Pharmacy`
  const [settling, setSettling] = useState(false)
  const [refunding, setRefunding] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const refunds = data.refunds.filter((refund) => refund.saleId === sale.id)
  const paid = salePaidMinor(sale)
  const refunded = saleRefundedMinor(data.refunds, sale.id)

  return (
    <Modal title={<Trans>Sale {sale.number}</Trans>} subtitle={`${formatDate(sale.createdAt)} · ${formatTime(sale.createdAt)}`} onClose={onClose} wide>
      <div className="receipt-print">
        <header className="receipt-head">
          <strong>{pharmacyName}</strong>
          {data.pharmacy.address && <span>{data.pharmacy.address}</span>}
          {data.pharmacy.phone && <span>{data.pharmacy.phone}</span>}
        </header>
        <div className="flex flex-wrap items-center gap-2">
          <BillStatusPill sale={sale} />
          <PaymentStatusPill sale={sale} />
          <Pill tone="muted">{sale.kind === 'retail' ? <Trans>Retail sale</Trans> : <Trans>Clinical bill</Trans>}</Pill>
          {sale.customerName && <span className="form-hint">{sale.customerName}</span>}
        </div>

        <DataTable className="receipt-table" columns={[t`Item`, t`Qty`, t`Price`, t`Total`]}>
          {sale.lines.map((line) => (
            <div key={line.id} role="row" className="table-row">
              <span role="cell">{line.description}</span>
              <span role="cell">{line.quantity}</span>
              <span role="cell">{formatMoney(line.unitPriceMinor, data.pharmacy.currency)}</span>
              <span role="cell">{formatMoney(Math.round(line.quantity * line.unitPriceMinor), data.pharmacy.currency)}</span>
            </div>
          ))}
        </DataTable>

        <dl className="receipt-totals">
          <div>
            <dt>
              <Trans>Subtotal</Trans>
            </dt>
            <dd>{formatMoney(saleSubtotalMinor(sale), data.pharmacy.currency)}</dd>
          </div>
          {sale.discountMinor > 0 && (
            <div>
              <dt>
                <Trans>Discount</Trans>
              </dt>
              <dd>−{formatMoney(sale.discountMinor, data.pharmacy.currency)}</dd>
            </div>
          )}
          <div className="receipt-total">
            <dt>
              <Trans>Total</Trans>
            </dt>
            <dd>{formatMoney(sale.totalMinor, data.pharmacy.currency)}</dd>
          </div>
          <div>
            <dt>
              <Trans>Paid</Trans>
            </dt>
            <dd>{formatMoney(paid, data.pharmacy.currency)}</dd>
          </div>
          {refunded > 0 && (
            <div>
              <dt>
                <Trans>Refunded</Trans>
              </dt>
              <dd>−{formatMoney(refunded, data.pharmacy.currency)}</dd>
            </div>
          )}
          {sale.status === 'open' && (
            <div>
              <dt>
                <Trans>Outstanding</Trans>
              </dt>
              <dd>{formatMoney(saleOutstandingMinor(sale, data.refunds), data.pharmacy.currency)}</dd>
            </div>
          )}
        </dl>

        {sale.payments.length > 0 && (
          <div>
            <h3 className="form-section-title">
              <Trans>Payments</Trans>
            </h3>
            <ul className="pharmacy-rows">
              {sale.payments.map((payment) => (
                <li key={payment.id}>
                  <span className="cell-stack">
                    <strong>{paymentMethodLabel[payment.method]}</strong>
                    <span className="cell-sub">
                      {formatDate(payment.paidAt)} · {formatTime(payment.paidAt)}
                      {payment.reference ? ` · ${payment.reference}` : ''}
                    </span>
                  </span>
                  <span>{formatMoney(payment.amountMinor, data.pharmacy.currency)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {refunds.length > 0 && (
          <div>
            <h3 className="form-section-title">
              <Trans>Refunds</Trans>
            </h3>
            <ul className="pharmacy-rows">
              {refunds.map((refund) => (
                <li key={refund.id}>
                  <span className="cell-stack">
                    <strong>{refund.reason}</strong>
                    <span className="cell-sub">
                      {formatDate(refund.refundedAt)} · {refund.restocked ? t`stock returned` : t`stock not returned`}
                    </span>
                  </span>
                  <span>−{formatMoney(refund.amountMinor, data.pharmacy.currency)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <div className="panel-footer">
        <Button variant="outline" type="button" onClick={() => window.print()}>
          <Printer2Icon size={15} aria-hidden /> <Trans>Print</Trans>
        </Button>
        {sale.status === 'open' && (
          <>
            <Button variant="outline" type="button" onClick={() => setCancelling(true)}>
              <Trans>Cancel bill</Trans>
            </Button>
            <Button type="button" onClick={() => setSettling(true)}>
              <Trans>Take payment</Trans>
            </Button>
          </>
        )}
        {sale.status === 'paid' && sale.totalMinor - refunded > 0 && (
          <Button variant="destructive" type="button" onClick={() => setRefunding(true)}>
            <Trans>Refund</Trans>
          </Button>
        )}
        <Button variant="ghost" type="button" onClick={onClose}>
          <Trans>Close</Trans>
        </Button>
      </div>

      {settling && <SettleDialog sale={sale} onClose={() => setSettling(false)} />}
      {refunding && <RefundDialog sale={sale} onClose={() => setRefunding(false)} />}
      {cancelling && <CancelDialog sale={sale} onClose={() => setCancelling(false)} />}
    </Modal>
  )
}
