import { useState, type ReactNode } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { PenIcon } from '@solar-icons/react/linear/pen'
import { usePharmacy } from '@/app/store/pharmacy-store'
import { batchRemaining, isExpired, productAvailable, productEarliestExpiry } from '@/shared/domain/pharmacy'
import type { Batch, Product } from '@/shared/domain/pharmacy-document'
import { formatDate, formatExpiry, formatMoney, formatQuantity, productCategoryLabel, productTypeLabel, todayKey } from '@/shared/lib/format'
import { Button } from '@/shared/ui/button'
import { DataTable } from '@/shared/ui/patterns/data-table'
import { Pill } from '@/shared/ui/patterns/fields'
import { Modal } from '@/shared/ui/patterns/modal'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/ui/tabs'
import { AdjustStockDialog } from './adjust-stock-dialog'
import { ExpiryText, RegulatoryPill, StockPill } from './stock-badges'

interface ProductDetailDialogProps {
  product: Product
  onClose: () => void
  onEdit: () => void
  onReceive: () => void
}

const Detail = ({ label, value }: { label: string; value: ReactNode }) => (
  <div className="flex flex-col gap-0.5">
    <dt className="text-xs text-muted-foreground">{label}</dt>
    <dd className="text-sm">{value}</dd>
  </div>
)

/**
 * Everything known about one product, grouped by the question being asked:
 * what it is, what is on the shelf, where it came from, what it sold for.
 * Actions stay here; the forms they open are the same dialogs used elsewhere.
 */
export const ProductDetailDialog = ({ product, onClose, onEdit, onReceive }: ProductDetailDialogProps) => {
  const { data } = usePharmacy()
  const { t } = useLingui()
  const [adjusting, setAdjusting] = useState<Batch | 'new' | null>(null)
  const today = todayKey()
  const currency = data.pharmacy.currency
  const available = productAvailable(data, product.id, today)
  const batches = data.batches
    .filter((batch) => batch.productId === product.id)
    .map((batch) => ({ batch, remaining: batchRemaining(data.stockMovements, batch.id) }))
    .filter((row) => row.remaining !== 0)
  const purchases = data.purchases
    .filter((purchase) => purchase.lines.some((line) => line.productId === product.id))
    .toSorted((a, b) => b.receivedAt.localeCompare(a.receivedAt))
  const saleLines = data.sales.flatMap((sale) =>
    sale.lines.filter((line) => line.productId === product.id).map((line) => ({ sale, line })),
  )
  const supplierName = new Map(data.suppliers.map((supplier) => [supplier.id, supplier.name]))
  const batchNumber = new Map(data.batches.map((batch) => [batch.id, batch.batchNumber]))
  const selling = product.sellingPriceMinor
  const margin = selling > 0 ? Math.round(((selling - product.purchasePriceMinor) / selling) * 100) : 0

  return (
    <Modal title={product.name} subtitle={`${product.sku} · ${productCategoryLabel[product.category]}`} onClose={onClose} wide>
      <Tabs defaultValue="overview">
        <TabsList variant="line" aria-label={t`Product sections`}>
          <TabsTrigger value="overview">{t`Overview`}</TabsTrigger>
          <TabsTrigger value="inventory">{t`Inventory`}</TabsTrigger>
          <TabsTrigger value="purchasing">{t`Purchasing`}</TabsTrigger>
          <TabsTrigger value="sales">{t`Sales`}</TabsTrigger>
          <TabsTrigger value="pricing">{t`Pricing`}</TabsTrigger>
          <TabsTrigger value="regulatory">{t`Regulatory`}</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="flex flex-col gap-4 pt-2">
          <div className="flex flex-wrap items-center gap-2">
            <StockPill available={available} minimumStock={product.minimumStock} />
            <RegulatoryPill value={product.regulatory} />
            {product.requiresPrescription && (
              <Pill tone="warn">
                <Trans>Rx only</Trans>
              </Pill>
            )}
            {product.trackExpiry && productEarliestExpiry(data.batches, product.id) && <ExpiryText expiry={productEarliestExpiry(data.batches, product.id)} today={today} />}
          </div>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Detail label={t`Category`} value={productCategoryLabel[product.category]} />
            <Detail label={t`Type`} value={productTypeLabel[product.type]} />
            <Detail label={t`Unit`} value={product.unit} />
            <Detail label={t`Brand`} value={product.brand ?? '—'} />
            <Detail label={t`Barcode`} value={product.barcode ?? '—'} />
            <Detail label={t`Minimum stock`} value={product.minimumStock} />
            <Detail label={t`On hand`} value={`${formatQuantity(batches.reduce((total, row) => total + row.remaining, 0))} ${product.unit}`} />
            <Detail label={t`Available`} value={`${formatQuantity(available)} ${product.unit}`} />
            <Detail label={t`Batches`} value={batches.length} />
            <Detail label={t`Storage`} value={product.storageRequirements ?? '—'} />
          </dl>
          <p className="form-hint">
            <Trans>Available excludes expired batches; on hand includes them until they are written off.</Trans>
          </p>
        </TabsContent>

        <TabsContent value="inventory" className="flex flex-col gap-3 pt-2">
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" type="button" onClick={onReceive}>
              <Trans>Receive stock</Trans>
            </Button>
            <Button variant="outline" type="button" onClick={() => setAdjusting('new')} disabled={data.batches.length === 0}>
              <Trans>Adjust stock</Trans>
            </Button>
          </div>
          <DataTable
            className="product-batches-table"
            columns={[t`Batch`, t`Expiry`, t`Remaining`, t`Cost`, t`Status`, null]}
            isEmpty={batches.length === 0}
            empty={<p className="empty-state"><Trans>No stock received for this product.</Trans></p>}
          >
            {batches.map(({ batch, remaining }) => (
              <div key={batch.id} role="row" className="table-row">
                <span role="cell" className="mono">{batch.batchNumber}</span>
                <span role="cell"><ExpiryText expiry={batch.expiryDate} today={today} /></span>
                <span role="cell">{formatQuantity(remaining)}</span>
                <span role="cell">{formatMoney(batch.unitCostMinor, currency)}</span>
                <span role="cell">
                  {isExpired(batch.expiryDate, today) ? <Pill tone="bad" dot><Trans>Expired</Trans></Pill> : <Pill tone="ok" dot><Trans>Available</Trans></Pill>}
                </span>
                <span role="cell">
                  <Button size="xs" variant="ghost" type="button" onClick={() => setAdjusting(batch)}>
                    <Trans>Adjust</Trans>
                  </Button>
                </span>
              </div>
            ))}
          </DataTable>
        </TabsContent>

        <TabsContent value="purchasing" className="flex flex-col gap-3 pt-2">
          {purchases.length === 0 ? (
            <p className="empty-state"><Trans>No supplier delivery included this product.</Trans></p>
          ) : (
            <ul className="pharmacy-rows">
              {purchases.map((purchase) => {
                const lines = purchase.lines.filter((line) => line.productId === product.id)
                return (
                  <li key={purchase.id}>
                    <span className="cell-stack">
                      <strong>{supplierName.get(purchase.supplierId) ?? purchase.supplierId}</strong>
                      <span className="cell-sub">{purchase.invoiceNumber} · {formatDate(purchase.receivedAt)} · {lines.map((line) => batchNumber.get(line.batchId) ?? '—').join(', ')}</span>
                    </span>
                    <span>{formatQuantity(lines.reduce((total, line) => total + line.quantity, 0))} {product.unit}</span>
                  </li>
                )
              })}
            </ul>
          )}
        </TabsContent>

        <TabsContent value="sales" className="flex flex-col gap-3 pt-2">
          {saleLines.length === 0 ? (
            <p className="empty-state"><Trans>This product has not been sold yet.</Trans></p>
          ) : (
            <ul className="pharmacy-rows">
              {saleLines.map(({ sale, line }) => (
                <li key={line.id}>
                  <span className="cell-stack">
                    <strong>{sale.number}</strong>
                    <span className="cell-sub">{formatDate(sale.createdAt)} · {sale.customerName ?? sale.kind}</span>
                  </span>
                  <span className="cell-stack">
                    <span className="text-right">{formatQuantity(line.quantity)} {product.unit}</span>
                    <span className="cell-sub text-right">{formatMoney(Math.round(line.quantity * line.unitPriceMinor), currency)}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </TabsContent>

        <TabsContent value="pricing" className="flex flex-col gap-3 pt-2">
          <div className="stat-chips">
            <span className="stat-chip"><strong>{formatMoney(product.purchasePriceMinor, currency)}</strong><span><Trans>purchase</Trans></span></span>
            <span className="stat-chip"><strong>{formatMoney(product.sellingPriceMinor, currency)}</strong><span><Trans>selling</Trans></span></span>
            <span className="stat-chip"><strong>{margin}%</strong><span><Trans>margin</Trans></span></span>
          </div>
          <p className="form-hint">
            <Trans>Prices are recorded per product. Each batch keeps the cost it was received at, so stock value follows the ledger.</Trans>
          </p>
        </TabsContent>

        <TabsContent value="regulatory" className="flex flex-col gap-3 pt-2">
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Detail label={t`Classification`} value={<RegulatoryPill value={product.regulatory} />} />
            <Detail label={t`Registration number`} value={product.registrationNumber ?? '—'} />
            <Detail label={t`Active ingredient`} value={product.activeIngredient ?? '—'} />
            <Detail label={t`Strength`} value={product.strength ?? '—'} />
            <Detail label={t`Dosage form`} value={product.dosageForm ?? '—'} />
            <Detail label={t`Species`} value={product.species ?? '—'} />
            <Detail label={t`Prescription only`} value={product.requiresPrescription ? t`Yes` : t`No`} />
            <Detail label={t`Track batches`} value={product.trackBatches ? t`Yes` : t`No`} />
            <Detail label={t`Track expiry`} value={product.trackExpiry ? t`Yes` : t`No`} />
          </dl>
          <p className="form-hint">
            <Trans>Classification is what the operator recorded. It is not proof of ข.ย.3 eligibility or of compliance.</Trans>
          </p>
          {productEarliestExpiry(data.batches, product.id) && (
            <p className="form-hint">
              <Trans>Earliest expiry</Trans>: {formatExpiry(productEarliestExpiry(data.batches, product.id))}
            </p>
          )}
        </TabsContent>
      </Tabs>

      <div className="panel-footer">
        <Button variant="outline" type="button" onClick={onEdit}>
          <PenIcon size={15} aria-hidden /> <Trans>Edit product</Trans>
        </Button>
        <Button variant="ghost" type="button" onClick={onClose}>
          <Trans>Close</Trans>
        </Button>
      </div>

      {adjusting !== null && <AdjustStockDialog batch={adjusting === 'new' ? undefined : adjusting} onClose={() => setAdjusting(null)} />}
    </Modal>
  )
}
