import { useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { AltArrowRightIcon } from '@solar-icons/react/linear/alt-arrow-right'
import { CartLargeIcon } from '@solar-icons/react/linear/cart-large'
import { BillListIcon } from '@solar-icons/react/linear/bill-list'
import { usePharmacy } from '@/app/store/pharmacy-store'
import type { Purchase } from '@/shared/domain/pharmacy-document'
import { formatDate, formatExpiry, formatMoney, formatQuantity } from '@/shared/lib/format'
import { Button } from '@/shared/ui/button'
import { DataTable, TableRow } from '@/shared/ui/patterns/data-table'
import { EmptyState } from '@/shared/ui/patterns/fields'
import { Modal } from '@/shared/ui/patterns/modal'

interface PurchasingPanelProps {
  onReceive: () => void
}

const PurchaseDetailDialog = ({ purchase, onClose }: { purchase: Purchase; onClose: () => void }) => {
  const { data } = usePharmacy()
  const { t } = useLingui()
  const supplier = data.suppliers.find((row) => row.id === purchase.supplierId)
  const productById = new Map(data.products.map((product) => [product.id, product]))
  const batchById = new Map(data.batches.map((batch) => [batch.id, batch]))

  return (
    <Modal
      title={<Trans>Received stock</Trans>}
      subtitle={`${supplier?.name ?? purchase.supplierId} · ${purchase.invoiceNumber}`}
      onClose={onClose}
      wide
    >
      <div className="stat-chips">
        <span className="stat-chip">
          <strong>{formatDate(purchase.receivedAt)}</strong>
          <span>
            <Trans>received</Trans>
          </span>
        </span>
        <span className="stat-chip">
          <strong>{purchase.lines.length}</strong>
          <span>
            <Trans>lines</Trans>
          </span>
        </span>
        <span className="stat-chip">
          <strong>{formatMoney(purchase.totalMinor, data.pharmacy.currency)}</strong>
          <span>
            <Trans>total</Trans>
          </span>
        </span>
      </div>
      <DataTable className="purchase-lines-table" columns={[t`Product`, t`Batch`, t`Expiry`, t`Quantity`, t`Unit cost`, t`Line total`]}>
        {purchase.lines.map((line) => {
          const product = productById.get(line.productId)
          const batch = batchById.get(line.batchId)
          return (
            <div key={line.id} role="row" className="table-row">
              <span role="cell">{product?.name ?? line.productId}</span>
              <span role="cell" className="mono">
                {batch?.batchNumber ?? '—'}
              </span>
              <span role="cell">{formatExpiry(batch?.expiryDate)}</span>
              <span role="cell">
                {formatQuantity(line.quantity)} {product?.unit}
              </span>
              <span role="cell">{formatMoney(line.unitCostMinor, data.pharmacy.currency)}</span>
              <span role="cell">{formatMoney(Math.round(line.quantity * line.unitCostMinor), data.pharmacy.currency)}</span>
            </div>
          )
        })}
      </DataTable>
      <div className="panel-footer">
        <Button variant="outline" type="button" onClick={onClose}>
          <Trans>Close</Trans>
        </Button>
      </div>
    </Modal>
  )
}

/** Supplier deliveries: the receiving history behind every batch. */
export const PurchasingPanel = ({ onReceive }: PurchasingPanelProps) => {
  const { data } = usePharmacy()
  const { t } = useLingui()
  const [openPurchase, setOpenPurchase] = useState<Purchase | null>(null)
  const supplierById = new Map(data.suppliers.map((supplier) => [supplier.id, supplier]))
  const purchases = [...data.purchases].toSorted((a, b) => b.receivedAt.localeCompare(a.receivedAt))

  return (
    <>
      <div className="table-toolbar">
        <span className="form-hint mr-auto">
          {data.suppliers.length} <Trans>suppliers</Trans> · {purchases.length} <Trans>received invoices</Trans>
        </span>
        <Button type="button" onClick={onReceive}>
          <CartLargeIcon size={16} aria-hidden /> <Trans>Receive stock</Trans>
        </Button>
      </div>

      <DataTable
        className="purchases-table"
        columns={[t`Received`, t`Supplier`, t`Invoice`, t`Lines`, t`Total`, null]}
        isEmpty={purchases.length === 0}
        empty={
          <EmptyState
            icon={<BillListIcon size={16} />}
            title={<Trans>No purchases yet</Trans>}
            hint={<Trans>Receiving a supplier delivery creates the purchase record and the stock batches together.</Trans>}
            action={
              <Button type="button" onClick={onReceive}>
                <CartLargeIcon size={16} aria-hidden /> <Trans>Receive stock</Trans>
              </Button>
            }
          />
        }
      >
        {purchases.map((purchase) => (
          <TableRow key={purchase.id} onActivate={() => setOpenPurchase(purchase)}>
            <span>{formatDate(purchase.receivedAt)}</span>
            <span>{supplierById.get(purchase.supplierId)?.name ?? '—'}</span>
            <span className="mono">{purchase.invoiceNumber}</span>
            <span>{purchase.lines.length}</span>
            <span>{formatMoney(purchase.totalMinor, data.pharmacy.currency)}</span>
            <span className="row-actions">
              <span className="row-icon" aria-hidden>
                <AltArrowRightIcon size={16} />
              </span>
            </span>
          </TableRow>
        ))}
      </DataTable>

      {openPurchase && <PurchaseDetailDialog purchase={openPurchase} onClose={() => setOpenPurchase(null)} />}
    </>
  )
}
