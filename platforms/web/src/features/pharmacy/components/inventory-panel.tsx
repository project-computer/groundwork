import { useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { AltArrowRightIcon } from '@solar-icons/react/linear/alt-arrow-right'
import { CartLargeIcon } from '@solar-icons/react/linear/cart-large'
import { ClipboardListIcon } from '@solar-icons/react/linear/clipboard-list'
import { MagnifierIcon } from '@solar-icons/react/linear/magnifier'
import { usePharmacy } from '@/app/store/pharmacy-store'
import { batchRemaining, isExpired } from '@/shared/domain/pharmacy'
import type { Batch } from '@/shared/domain/pharmacy-document'
import { formatDate, formatQuantity, todayKey } from '@/shared/lib/format'
import { Button } from '@/shared/ui/button'
import { DataTable, TableRow } from '@/shared/ui/patterns/data-table'
import { EmptyState, Pill, SearchField } from '@/shared/ui/patterns/fields'
import { AdjustStockDialog } from './adjust-stock-dialog'
import { ExpiryText } from './stock-badges'

interface InventoryPanelProps {
  onReceive: () => void
}

/**
 * Batch-level inventory. Quantities are read from the ledger, never from an
 * editable balance, so this table is the truth the reducer already enforces.
 */
export const InventoryPanel = ({ onReceive }: InventoryPanelProps) => {
  const { data } = usePharmacy()
  const { t } = useLingui()
  const [query, setQuery] = useState('')
  const [adjusting, setAdjusting] = useState<Batch | 'new' | null>(null)
  const today = todayKey()
  const productById = new Map(data.products.map((product) => [product.id, product]))

  const needle = query.trim().toLowerCase()
  const rows = data.batches
    .flatMap((batch) => {
      const product = productById.get(batch.productId)
      return product ? [{ batch, remaining: batchRemaining(data.stockMovements, batch.id), product }] : []
    })
    .filter((row) => row.remaining !== 0)
    .filter((row) => {
      if (!needle) return true
      return row.product.name.toLowerCase().includes(needle) || row.batch.batchNumber.toLowerCase().includes(needle) || row.product.sku.toLowerCase().includes(needle)
    })
    .toSorted((a, b) => (a.batch.expiryDate ?? '9999-12').localeCompare(b.batch.expiryDate ?? '9999-12') || a.product.name.localeCompare(b.product.name))

  const hasBatches = data.batches.length > 0

  return (
    <>
      <div className="table-toolbar">
        <SearchField
          className="toolbar-search"
          name="inventory-search"
          value={query}
          onValueChange={setQuery}
          placeholder={t`Search by product, SKU or batch`}
          aria-label={t`Search inventory`}
        />
        <Button variant="outline" type="button" onClick={() => setAdjusting('new')} disabled={!hasBatches}>
          <ClipboardListIcon size={16} aria-hidden /> <Trans>Adjust stock</Trans>
        </Button>
        <Button type="button" onClick={onReceive}>
          <CartLargeIcon size={16} aria-hidden /> <Trans>Receive stock</Trans>
        </Button>
      </div>

      <DataTable
        className="batches-table"
        columns={[t`Product`, t`Batch`, t`Expiry`, t`Remaining`, t`Status`, null]}
        isEmpty={rows.length === 0}
        empty={
          hasBatches ? (
            <EmptyState
              icon={<MagnifierIcon size={16} />}
              title={<Trans>No batch matches the current search</Trans>}
              hint={<Trans>Try a different product name, SKU or batch number.</Trans>}
              action={
                <Button variant="outline" size="sm" type="button" onClick={() => setQuery('')}>
                  <Trans>Clear search</Trans>
                </Button>
              }
            />
          ) : (
            <EmptyState
              icon={<CartLargeIcon size={16} />}
              title={<Trans>No stock received yet</Trans>}
              hint={<Trans>Receive a supplier delivery to create the first batch.</Trans>}
              action={
                <Button type="button" onClick={onReceive}>
                  <CartLargeIcon size={16} aria-hidden /> <Trans>Receive stock</Trans>
                </Button>
              }
            />
          )
        }
      >
        {rows.map(({ batch, remaining, product }) => {
          const expired = isExpired(batch.expiryDate, today)
          return (
            <TableRow key={batch.id} onActivate={() => setAdjusting(batch)}>
              <span className="cell-stack">
                <strong>{product.name}</strong>
                <span className="cell-sub mono">{product.sku}</span>
              </span>
              <span className="mono">{batch.batchNumber}</span>
              <span>
                <ExpiryText expiry={batch.expiryDate} today={today} />
              </span>
              <span>
                {formatQuantity(remaining)} <span className="cell-sub">{product.unit}</span>
              </span>
              <span>
                {expired ? (
                  <Pill tone="bad" dot>
                    <Trans>Expired</Trans>
                  </Pill>
                ) : (
                  <Pill tone="ok" dot>
                    <Trans>Available</Trans>
                  </Pill>
                )}
              </span>
              <span className="row-actions">
                <span className="row-icon" aria-hidden>
                  <AltArrowRightIcon size={16} />
                </span>
              </span>
            </TableRow>
          )
        })}
      </DataTable>

      {hasBatches && (
        <p className="form-hint">
          <Trans>Open a batch to record a stock count, damage, expiry write-off, supplier return or internal use. Every adjustment keeps its reason in the audit trail.</Trans>
          {data.stockMovements.length > 0 && <> {t`Last movement ${formatDate(data.stockMovements[0].occurredAt)}.`}</>}
        </p>
      )}

      {adjusting !== null && <AdjustStockDialog batch={adjusting === 'new' ? undefined : adjusting} onClose={() => setAdjusting(null)} />}
    </>
  )
}
