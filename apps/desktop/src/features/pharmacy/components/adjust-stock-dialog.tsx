import { useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { usePharmacy, type StockAdjustmentKind } from '@/app/store/pharmacy-store'
import { batchRemaining } from '@/shared/domain/pharmacy'
import type { Batch } from '@/shared/domain/pharmacy-document'
import { formatExpiry, formatQuantity } from '@/shared/lib/format'
import { Button } from '@/shared/ui/button'
import { Input } from '@/shared/ui/input'
import { Field } from '@/shared/ui/patterns/fields'
import { Modal } from '@/shared/ui/patterns/modal'
import { Select } from '@/shared/ui/select'

interface AdjustStockDialogProps {
  /** Preselected when opened from a batch row; omitted for a blank adjustment. */
  batch?: Batch
  onClose: () => void
}

/**
 * Manual stock movement. A count enters the counted quantity (the store
 * computes the delta); every other reason removes a quantity. The reducer
 * refuses a removal below the batch balance and requires a reason.
 */
export const AdjustStockDialog = ({ batch, onClose }: AdjustStockDialogProps) => {
  const { data, dispatch } = usePharmacy()
  const { t } = useLingui()
  const productById = new Map(data.products.map((product) => [product.id, product]))
  const [batchId, setBatchId] = useState(batch?.id ?? data.batches[0]?.id ?? '')
  const [kind, setKind] = useState<StockAdjustmentKind>('stock_count')
  const [quantity, setQuantity] = useState('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)

  const selected = data.batches.find((row) => row.id === batchId)
  const product = selected ? productById.get(selected.productId) : undefined
  const remaining = selected ? batchRemaining(data.stockMovements, selected.id) : 0
  const parsed = Number(quantity)
  const delta = kind === 'stock_count' ? (Number.isFinite(parsed) ? parsed - remaining : 0) : Number.isFinite(parsed) ? -Math.abs(parsed) : 0

  const submit = () => {
    if (!selected || !product) {
      setError(t`Choose a batch to adjust.`)
      return
    }
    if (!quantity.trim() || !Number.isFinite(parsed)) {
      setError(t`Enter a quantity.`)
      return
    }
    if (kind === 'stock_count' && parsed < 0) {
      setError(t`The counted quantity cannot be negative.`)
      return
    }
    if (kind !== 'stock_count' && parsed <= 0) {
      setError(t`Enter a quantity above zero to remove.`)
      return
    }
    if (!reason.trim()) {
      setError(t`Give a reason for the adjustment.`)
      return
    }
    dispatch({ type: 'stockAdjust', batchId: selected.id, kind, quantityDelta: delta, reason })
    onClose()
  }

  return (
    <Modal title={<Trans>Adjust stock</Trans>} subtitle={<Trans>The change is recorded against the batch with your reason.</Trans>} onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        <div className="form-grid">
          <Field label={t`Batch`} htmlFor="adjust-batch">
            <Select
              id="adjust-batch"
              name="adjust-batch"
              value={batchId}
              onValueChange={setBatchId}
              options={data.batches.map((row) => {
                const rowProduct = productById.get(row.productId)
                return {
                  value: row.id,
                  label: `${rowProduct?.name ?? row.productId} · ${row.batchNumber} · ${formatExpiry(row.expiryDate)} · ${formatQuantity(batchRemaining(data.stockMovements, row.id))} ${rowProduct?.unit ?? ''}`,
                }
              })}
            />
          </Field>
          <Field label={t`Reason type`} htmlFor="adjust-kind">
            <Select
              id="adjust-kind"
              name="adjust-kind"
              value={kind}
              onValueChange={(value) => {
                setKind(value)
                setQuantity('')
              }}
              options={[
                { value: 'stock_count', label: t`Stock count correction` },
                { value: 'damaged', label: t`Damaged` },
                { value: 'expired', label: t`Expired write-off` },
                { value: 'supplier_return', label: t`Return to supplier` },
                { value: 'internal_consumption', label: t`Internal use` },
              ]}
            />
          </Field>
          <Field label={kind === 'stock_count' ? t`Counted quantity` : t`Quantity to remove`} htmlFor="adjust-quantity">
            <Input
              id="adjust-quantity"
              name="adjust-quantity"
              type="number"
              min="0"
              step="any"
              inputMode="decimal"
              value={quantity}
              onChange={(event) => setQuantity(event.target.value)}
            />
          </Field>
          <Field label={t`Reason`} htmlFor="adjust-reason">
            <Input id="adjust-reason" name="adjust-reason" autoComplete="off" placeholder={t`e.g. broken bottle during count`} value={reason} onChange={(event) => setReason(event.target.value)} />
          </Field>
        </div>

        {selected && product && (
          <p className="form-hint">
            <Trans>Current balance</Trans>: {formatQuantity(remaining)} {product.unit} →{' '}
            <strong>
              {formatQuantity(remaining + delta)} {product.unit}
            </strong>{' '}
            ({delta > 0 ? '+' : ''}
            {formatQuantity(delta)})
          </p>
        )}
        {data.batches.length === 0 && (
          <p className="form-hint">
            <Trans>No batches exist yet. Receive stock first.</Trans>
          </p>
        )}
        {error && (
          <p className="form-hint is-bad" role="alert">
            {error}
          </p>
        )}
        <div className="panel-footer">
          <Button variant="outline" type="button" onClick={onClose}>
            <Trans>Cancel</Trans>
          </Button>
          <Button type="submit" disabled={data.batches.length === 0}>
            <Trans>Record adjustment</Trans>
          </Button>
        </div>
      </form>
    </Modal>
  )
}
