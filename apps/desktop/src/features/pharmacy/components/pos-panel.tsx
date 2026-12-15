import { useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { AddIcon } from '@solar-icons/react/linear/add'
import { CloseCircleIcon } from '@solar-icons/react/linear/close-circle'
import { MagnifierIcon } from '@solar-icons/react/linear/magnifier'
import { MinusIcon } from '@solar-icons/react/linear/minus'
import { usePharmacy } from '@/app/store/pharmacy-store'
import { productAvailable } from '@/shared/domain/pharmacy'
import { PAYMENT_METHODS, type PaymentMethod, type Sale } from '@/shared/domain/pharmacy-document'
import { formatDate, formatMoney, formatQuantity, paymentMethodLabel, todayKey } from '@/shared/lib/format'
import { Button } from '@/shared/ui/button'
import { Input } from '@/shared/ui/input'
import { DataTable, TableRow } from '@/shared/ui/patterns/data-table'
import { EmptyState, Field, Panel, Pill, SearchField } from '@/shared/ui/patterns/fields'
import { Select } from '@/shared/ui/select'
import { BillStatusPill, PaymentStatusPill, SaleDetailDialog } from './sale-dialogs'
import { usePharmacySubmit } from './use-pharmacy-submit'

type PosMode = 'new' | 'open' | 'history'

interface CartLine {
  key: string
  productId: string
  description: string
  quantity: number
  unitPriceMinor: number
}

/**
 * The counter: search or scan, build a cart, charge. Stock is only allocated
 * when the sale is completed by the reducer, so the cart is a draft and the
 * ledger stays the authority. Held bills reserve nothing until settled.
 */
export const PosPanel = () => {
  const { data } = usePharmacy()
  const { t } = useLingui()
  const [mode, setMode] = useState<PosMode>('new')
  const [query, setQuery] = useState('')
  const [cart, setCart] = useState<CartLine[]>([])
  const [customer, setCustomer] = useState('')
  const [discount, setDiscount] = useState('0.00')
  const enabledMethods = data.pharmacy.paymentMethods ?? PAYMENT_METHODS
  const [method, setMethod] = useState<PaymentMethod>(enabledMethods[0] ?? 'cash')
  const [reference, setReference] = useState('')
  const [detail, setDetail] = useState<Sale | null>(null)
  const today = todayKey()

  const availableOf = (productId: string) => productAvailable(data, productId, today)
  const needle = query.trim().toLowerCase()
  const results = data.products
    .filter((product) => {
      if (!needle) return true
      return product.name.toLowerCase().includes(needle) || product.sku.toLowerCase().includes(needle) || (product.barcode?.toLowerCase().includes(needle) ?? false)
    })
    .toSorted((a, b) => a.name.localeCompare(b.name))
    .slice(0, 8)

  const subtotalMinor = cart.reduce((total, line) => total + Math.round(line.quantity * line.unitPriceMinor), 0)
  const discountMinor = Math.round(Number(discount || '0') * 100)
  const totalMinor = subtotalMinor - discountMinor
  const discountValid = Number.isFinite(discountMinor) && discountMinor >= 0 && discountMinor <= subtotalMinor

  const add = (productId: string) => {
    const product = data.products.find((row) => row.id === productId)
    if (!product) return
    const available = availableOf(productId)
    setCart((current) => {
      const existing = current.find((line) => line.productId === productId)
      if (existing) {
        if (existing.quantity >= available) return current
        return current.map((line) => (line.key === existing.key ? { ...line, quantity: line.quantity + 1 } : line))
      }
      if (available <= 0) return current
      return [...current, { key: crypto.randomUUID(), productId, description: product.name, quantity: 1, unitPriceMinor: product.sellingPriceMinor }]
    })
  }

  const setQuantity = (key: string, quantity: number) => {
    setCart((current) =>
      current.map((line) => {
        if (line.key !== key) return line
        const available = availableOf(line.productId)
        return { ...line, quantity: Math.max(1, Math.min(quantity, available)) }
      }),
    )
  }

  const reset = () => {
    setCart([])
    setCustomer('')
    setDiscount('0.00')
    setReference('')
  }

  // The cart is emptied only when the reducer accepted the sale; a refused
  // charge or hold keeps the cart and shows why (BUG-04).
  const { submit, error: rejection } = usePharmacySubmit(() => reset())

  const checkout = () => {
    submit({
      type: 'saleComplete',
      kind: 'retail',
      customerName: customer,
      lines: cart.map((line) => ({ productId: line.productId, description: line.description, quantity: line.quantity, unitPriceMinor: line.unitPriceMinor })),
      discountMinor,
      payment: { method, reference },
    })
  }

  const hold = () => {
    submit({
      type: 'saleHold',
      kind: 'retail',
      customerName: customer,
      lines: cart.map((line) => ({ productId: line.productId, description: line.description, quantity: line.quantity, unitPriceMinor: line.unitPriceMinor })),
      discountMinor,
    })
  }

  const openBills = data.sales.filter((sale) => sale.status === 'open')
  const history = [...data.sales].toSorted((a, b) => b.createdAt.localeCompare(a.createdAt))

  return (
    <>
      <div className="segmented" role="group" aria-label={t`Point of sale`}>
        <button type="button" aria-pressed={mode === 'new'} className={mode === 'new' ? 'active' : ''} onClick={() => setMode('new')}>
          <Trans>New sale</Trans>
        </button>
        <button type="button" aria-pressed={mode === 'open'} className={mode === 'open' ? 'active' : ''} onClick={() => setMode('open')}>
          <Trans>Open bills</Trans> {openBills.length > 0 ? `(${openBills.length})` : ''}
        </button>
        <button type="button" aria-pressed={mode === 'history'} className={mode === 'history' ? 'active' : ''} onClick={() => setMode('history')}>
          <Trans>Sales history</Trans>
        </button>
      </div>

      {mode === 'new' && (
        <div className="pos-grid">
          <Panel title={t`Find a product`} description={t`Search by name, SKU or barcode.`}>
            <SearchField
              className="mb-3"
              name="pos-search"
              value={query}
              onValueChange={setQuery}
              placeholder={t`Search product or scan barcode…`}
              aria-label={t`Search products for sale`}
            />
            {data.products.length === 0 ? (
              <EmptyState icon={<MagnifierIcon size={16} />} title={<Trans>No products in the catalog</Trans>} hint={<Trans>Add products in the Products tab first.</Trans>} />
            ) : results.length === 0 ? (
              <p className="empty-state">
                <Trans>No product matches that search.</Trans>
              </p>
            ) : (
              <ul className="pharmacy-rows">
                {results.map((product) => {
                  const available = availableOf(product.id)
                  return (
                    <li key={product.id}>
                      <span className="cell-stack">
                        <strong className="flex items-center gap-2">
                          {product.name}
                          {product.requiresPrescription && (
                            <Pill tone="warn">
                              <Trans>Rx only</Trans>
                            </Pill>
                          )}
                        </strong>
                        <span className="cell-sub">
                          {product.sku} · {formatMoney(product.sellingPriceMinor, data.pharmacy.currency)} ·{' '}
                          {available > 0 ? t`${formatQuantity(available)} ${product.unit} available` : t`Out of stock`}
                        </span>
                      </span>
                      <Button type="button" size="sm" variant="outline" onClick={() => add(product.id)} disabled={available <= 0 || product.requiresPrescription}>
                        <AddIcon size={14} aria-hidden /> <Trans>Add</Trans>
                      </Button>
                    </li>
                  )
                })}
              </ul>
            )}
          </Panel>

          <Panel title={t`Cart`} description={t`Nothing is deducted from stock until the sale is completed.`}>
            {cart.length === 0 ? (
              <p className="empty-state">
                <Trans>Add a product to start the sale.</Trans>
              </p>
            ) : (
              <ul className="pharmacy-rows">
                {cart.map((line) => (
                  <li key={line.key}>
                    <span className="cell-stack">
                      <strong>{line.description}</strong>
                      <span className="cell-sub">{formatMoney(line.unitPriceMinor, data.pharmacy.currency)} each</span>
                    </span>
                    <span className="flex items-center gap-1">
                      <Button type="button" size="icon-xs" variant="outline" aria-label={t`One less`} onClick={() => setQuantity(line.key, line.quantity - 1)}>
                        <MinusIcon size={12} aria-hidden />
                      </Button>
                      <span className="w-8 text-center tabular-nums">{line.quantity}</span>
                      <Button type="button" size="icon-xs" variant="outline" aria-label={t`One more`} onClick={() => setQuantity(line.key, line.quantity + 1)}>
                        <AddIcon size={12} aria-hidden />
                      </Button>
                      <Button type="button" size="icon-xs" variant="ghost" aria-label={t`Remove ${line.description}`} onClick={() => setCart((current) => current.filter((row) => row.key !== line.key))}>
                        <CloseCircleIcon size={14} aria-hidden />
                      </Button>
                    </span>
                    <strong>{formatMoney(Math.round(line.quantity * line.unitPriceMinor), data.pharmacy.currency)}</strong>
                  </li>
                ))}
              </ul>
            )}

            <div className="form-grid mt-3">
              <Field label={t`Customer (optional)`} htmlFor="pos-customer">
                <Input id="pos-customer" name="pos-customer" autoComplete="off" value={customer} onChange={(event) => setCustomer(event.target.value)} />
              </Field>
              <Field label={t`Discount`} htmlFor="pos-discount">
                <Input id="pos-discount" name="pos-discount" type="number" min="0" step="0.01" inputMode="decimal" value={discount} aria-invalid={!discountValid || undefined} onChange={(event) => setDiscount(event.target.value)} />
              </Field>
              <Field label={t`Payment method`} htmlFor="pos-method">
                <Select id="pos-method" name="pos-method" value={method} onValueChange={setMethod} options={enabledMethods.map((value) => ({ value, label: paymentMethodLabel[value] }))} />
              </Field>
              <Field label={t`Reference (optional)`} htmlFor="pos-reference">
                <Input id="pos-reference" name="pos-reference" autoComplete="off" value={reference} onChange={(event) => setReference(event.target.value)} />
              </Field>
            </div>

            <div className="pos-total">
              <span>
                <Trans>Total</Trans>
              </span>
              <strong>{formatMoney(totalMinor, data.pharmacy.currency)}</strong>
            </div>
            {!discountValid && (
              <p className="form-hint is-bad" role="alert">
                <Trans>The discount must be between zero and the subtotal.</Trans>
              </p>
            )}
            {rejection && (
              <p className="form-hint is-bad" role="alert">
                {rejection}
              </p>
            )}
            <div className="panel-footer">
              <Button variant="outline" type="button" onClick={hold} disabled={cart.length === 0 || !discountValid}>
                <Trans>Hold bill</Trans>
              </Button>
              <Button type="button" onClick={checkout} disabled={cart.length === 0 || !discountValid} data-testid="pos-charge">
                <Trans>Charge</Trans>
              </Button>
            </div>
          </Panel>
        </div>
      )}

      {mode === 'open' && (
        <DataTable
          className="bills-table"
          columns={[t`Bill`, t`Opened`, t`Kind`, t`Customer`, t`Total`, null]}
          isEmpty={openBills.length === 0}
          empty={<EmptyState icon={<MagnifierIcon size={16} />} title={<Trans>No open bills</Trans>} hint={<Trans>A bill held at the counter waits here until it is settled or voided.</Trans>} />}
        >
          {openBills.map((sale) => (
            <TableRow key={sale.id} onActivate={() => setDetail(sale)}>
              <span className="mono">{sale.number}</span>
              <span>{formatDate(sale.createdAt)}</span>
              <span>{sale.kind === 'retail' ? <Trans>Retail</Trans> : <Trans>Clinical</Trans>}</span>
              <span>{sale.customerName ?? '—'}</span>
              <span>{formatMoney(sale.totalMinor, data.pharmacy.currency)}</span>
              <span className="row-actions">
                <BillStatusPill sale={sale} />
              </span>
            </TableRow>
          ))}
        </DataTable>
      )}

      {mode === 'history' && (
        <DataTable
          className="bills-table"
          columns={[t`Bill`, t`Date`, t`Kind`, t`Customer`, t`Total`, t`Bill`, t`Payment`, null]}
          isEmpty={history.length === 0}
          empty={<EmptyState icon={<MagnifierIcon size={16} />} title={<Trans>No sales yet</Trans>} hint={<Trans>Completed sales and clinical bills appear here.</Trans>} />}
        >
          {history.map((sale) => (
            <TableRow key={sale.id} onActivate={() => setDetail(sale)}>
              <span className="mono">{sale.number}</span>
              <span>{formatDate(sale.createdAt)}</span>
              <span>{sale.kind === 'retail' ? <Trans>Retail</Trans> : <Trans>Clinical</Trans>}</span>
              <span>{sale.customerName ?? '—'}</span>
              <span>{formatMoney(sale.totalMinor, data.pharmacy.currency)}</span>
              <span>
                <BillStatusPill sale={sale} />
              </span>
              <span>
                <PaymentStatusPill sale={sale} />
              </span>
              <span className="row-actions" aria-hidden>
                ›
              </span>
            </TableRow>
          ))}
        </DataTable>
      )}

      {detail && <SaleDetailDialog sale={detail} onClose={() => setDetail(null)} />}
    </>
  )
}
