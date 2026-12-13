import { useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { AddIcon } from '@solar-icons/react/linear/add'
import { CloseCircleIcon } from '@solar-icons/react/linear/close-circle'
import { usePharmacy } from '@/app/store/pharmacy-store'
import type { Product } from '@/shared/domain/pharmacy-document'
import { formatMoney, formatQuantity, todayKey } from '@/shared/lib/format'
import { Button } from '@/shared/ui/button'
import { Input } from '@/shared/ui/input'
import { DatePicker } from '@/shared/ui/patterns/date-picker'
import { Field } from '@/shared/ui/patterns/fields'
import { Modal } from '@/shared/ui/patterns/modal'
import { Select } from '@/shared/ui/select'
import { usePharmacySubmit } from './use-pharmacy-submit'

interface ReceiveStockDialogProps {
  onClose: () => void
}

interface LineDraft {
  key: string
  productId: string
  batchNumber: string
  expiryDate: string
  quantity: string
  unitCost: string
}

const emptyLine = (product?: Product): LineDraft => ({
  key: crypto.randomUUID(),
  productId: product?.id ?? '',
  batchNumber: '',
  expiryDate: '',
  quantity: '',
  unitCost: product ? (product.purchasePriceMinor / 100).toFixed(2) : '0.00',
})

/**
 * The receiving transaction: supplier invoice + repeatable lines. Confirming
 * dispatches one purchase; the reducer creates the batches and ledger
 * movements together, so the screen never writes stock itself.
 */
export const ReceiveStockDialog = ({ onClose }: ReceiveStockDialogProps) => {
  const { data } = usePharmacy()
  const { t } = useLingui()
  const [supplierId, setSupplierId] = useState(data.suppliers[0]?.id ?? '')
  const [invoiceNumber, setInvoiceNumber] = useState('')
  const [receivedOn, setReceivedOn] = useState(todayKey())
  const [lines, setLines] = useState<LineDraft[]>(() => [emptyLine(data.products[0])])
  const [error, setError] = useState<string | null>(null)
  // Closes only when the purchase was accepted (no duplicate invoice, no
  // expired batch…); a refusal keeps every line and shows the reason.
  const { submit: submitPurchase, error: rejection } = usePharmacySubmit(onClose)

  const productById = new Map(data.products.map((product) => [product.id, product]))
  const blocked = data.products.length === 0 || data.suppliers.length === 0

  const setLine = (key: string, patch: Partial<LineDraft>) =>
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...patch } : line)))

  const changeProduct = (key: string, productId: string) => {
    const product = productById.get(productId)
    setLine(key, { productId, batchNumber: '', expiryDate: '', unitCost: product ? (product.purchasePriceMinor / 100).toFixed(2) : '0.00' })
  }

  const totalQuantity = lines.reduce((total, line) => total + (Number(line.quantity) || 0), 0)
  const totalMinor = lines.reduce((total, line) => total + Math.round((Number(line.quantity) || 0) * Math.round(Number(line.unitCost || '0') * 100)), 0)

  const submit = () => {
    if (!supplierId) {
      setError(t`Choose a supplier.`)
      return
    }
    if (!invoiceNumber.trim()) {
      setError(t`Enter the supplier invoice number.`)
      return
    }
    for (const line of lines) {
      const product = productById.get(line.productId)
      if (!product) {
        setError(t`Choose a product on every line.`)
        return
      }
      if (!(Number(line.quantity) > 0)) {
        setError(t`Enter a quantity above zero for ${product.name}.`)
        return
      }
      if (Number(line.unitCost) < 0 || !Number.isFinite(Number(line.unitCost))) {
        setError(t`Enter a valid unit cost for ${product.name}.`)
        return
      }
      if (product.trackBatches && !line.batchNumber.trim()) {
        setError(t`Enter the batch number for ${product.name}.`)
        return
      }
      if (product.trackExpiry && !line.expiryDate) {
        setError(t`Enter the expiry month for ${product.name}.`)
        return
      }
    }
    setError(null)
    submitPurchase({
      type: 'purchaseReceive',
      supplierId,
      invoiceNumber,
      receivedAt: new Date(`${receivedOn}T12:00:00`).toISOString(),
      lines: lines.map((line) => ({
        productId: line.productId,
        batchNumber: line.batchNumber,
        expiryDate: line.expiryDate || undefined,
        quantity: Number(line.quantity),
        unitCostMinor: Math.round(Number(line.unitCost) * 100),
      })),
    })
  }

  return (
    <Modal title={<Trans>Receive stock</Trans>} subtitle={<Trans>One supplier invoice can carry several products and several batches.</Trans>} onClose={onClose} wide>
      {blocked ? (
        <>
          <p className="form-hint">
            {data.products.length === 0 ? <Trans>Add a product in the Products tab first.</Trans> : <Trans>Add a supplier in the Suppliers tab first.</Trans>}
          </p>
          <div className="panel-footer">
            <Button variant="outline" type="button" onClick={onClose}>
              <Trans>Close</Trans>
            </Button>
          </div>
        </>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            submit()
          }}
        >
          <div className="form-grid">
            <Field label={t`Supplier`} htmlFor="receive-supplier">
              <Select id="receive-supplier" name="receive-supplier" value={supplierId} onValueChange={setSupplierId} options={data.suppliers.map((supplier) => ({ value: supplier.id, label: supplier.name }))} />
            </Field>
            <Field label={t`Supplier invoice`} htmlFor="receive-invoice">
              <Input id="receive-invoice" name="receive-invoice" autoComplete="off" spellCheck={false} value={invoiceNumber} onChange={(event) => setInvoiceNumber(event.target.value)} />
            </Field>
            <Field label={t`Purchase date`} htmlFor="receive-date">
              <DatePicker id="receive-date" label={t`Purchase date`} value={receivedOn} onChange={setReceivedOn} />
            </Field>
          </div>

          <h3 className="form-section-title">
            <Trans>Products</Trans>
          </h3>
          <div className="flex flex-col gap-3">
            {lines.map((line, index) => {
              const product = productById.get(line.productId)
              return (
                <fieldset key={line.key} className="rounded-lg border p-3">
                  <legend className="px-1 text-xs font-medium text-muted-foreground">
                    <Trans>Line {index + 1}</Trans>
                  </legend>
                  <div className="form-grid">
                    <Field label={t`Product`} htmlFor={`receive-product-${line.key}`}>
                      <Select
                        id={`receive-product-${line.key}`}
                        name={`receive-product-${line.key}`}
                        value={line.productId}
                        onValueChange={(value) => changeProduct(line.key, value)}
                        options={data.products.map((row) => ({ value: row.id, label: `${row.name} · ${row.sku}` }))}
                      />
                    </Field>
                    {product?.trackBatches && (
                      <Field label={t`Batch number`} htmlFor={`receive-batch-${line.key}`}>
                        <Input id={`receive-batch-${line.key}`} name={`receive-batch-${line.key}`} autoComplete="off" spellCheck={false} value={line.batchNumber} onChange={(event) => setLine(line.key, { batchNumber: event.target.value })} />
                      </Field>
                    )}
                    {product?.trackExpiry && (
                      <Field label={t`Expiry month`} htmlFor={`receive-expiry-${line.key}`}>
                        <Input id={`receive-expiry-${line.key}`} name={`receive-expiry-${line.key}`} type="month" value={line.expiryDate} onChange={(event) => setLine(line.key, { expiryDate: event.target.value })} />
                      </Field>
                    )}
                    <Field label={product ? t`Quantity (${product.unit})` : t`Quantity`} htmlFor={`receive-quantity-${line.key}`}>
                      <Input id={`receive-quantity-${line.key}`} name={`receive-quantity-${line.key}`} type="number" min="0" step="any" inputMode="decimal" value={line.quantity} onChange={(event) => setLine(line.key, { quantity: event.target.value })} />
                    </Field>
                    <Field label={t`Unit cost`} htmlFor={`receive-cost-${line.key}`}>
                      <Input id={`receive-cost-${line.key}`} name={`receive-cost-${line.key}`} type="number" min="0" step="0.01" inputMode="decimal" value={line.unitCost} onChange={(event) => setLine(line.key, { unitCost: event.target.value })} />
                    </Field>
                  </div>
                  {lines.length > 1 && (
                    <Button variant="ghost" size="sm" type="button" onClick={() => setLines((current) => current.filter((row) => row.key !== line.key))}>
                      <CloseCircleIcon size={14} aria-hidden /> <Trans>Remove line</Trans>
                    </Button>
                  )}
                </fieldset>
              )
            })}
          </div>
          <Button variant="outline" size="sm" type="button" className="mt-3" onClick={() => setLines((current) => [...current, emptyLine(data.products[0])])}>
            <AddIcon size={14} aria-hidden /> <Trans>Add another line</Trans>
          </Button>

          <div className="stat-chips mt-4">
            <span className="stat-chip">
              <strong>
                {formatQuantity(totalQuantity)} {t`units`}
              </strong>
            </span>
            <span className="stat-chip">
              <strong>{formatMoney(totalMinor, data.pharmacy.currency)}</strong>
              <span>
                <Trans>total cost</Trans>
              </span>
            </span>
          </div>

          {(rejection ?? error) && (
            <p className="form-hint is-bad" role="alert">
              {rejection ?? error}
            </p>
          )}
          <div className="panel-footer">
            <Button variant="outline" type="button" onClick={onClose}>
              <Trans>Cancel</Trans>
            </Button>
            <Button type="submit">
              <Trans>Receive stock</Trans>
            </Button>
          </div>
        </form>
      )}
    </Modal>
  )
}
