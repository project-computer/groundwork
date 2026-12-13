import { useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { usePharmacy } from '@/app/store/pharmacy-store'
import { attentionBatches, batchRemaining, productAvailable, stockValueMinor } from '@/shared/domain/pharmacy'
import { formatMoney, formatQuantity, shiftDays, todayKey } from '@/shared/lib/format'
import { Panel, Pill, StatChip, StatChips } from '@/shared/ui/patterns/fields'
import { Select } from '@/shared/ui/select'
import { ExpiryText } from './stock-badges'

type Period = 'today' | '7d' | '30d' | 'all'

const periodStart = (period: Period): string | null => {
  if (period === 'all') return null
  if (period === 'today') return todayKey()
  return shiftDays(todayKey(), period === '7d' ? -6 : -29)
}

/**
 * The local calendar day (YYYY-MM-DD) an instant falls on. Timestamps are
 * stored as UTC ISO strings, so slicing the first ten characters puts an
 * early-morning sale (00:00–07:00 in ICT) on the previous day (BUG-13).
 * Deliberately local rather than the clinic-offset conversion in
 * `shared/lib/schedule` (`apptDay`): the period bounds here come from
 * `todayKey()`, which is browser-local, so both sides must agree.
 */
const localDayKey = (iso: string): string => {
  const instant = Date.parse(iso)
  if (Number.isNaN(instant)) return iso.slice(0, 10)
  const date = new Date(instant)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

/**
 * Read-only view of the ledger and the money: what sold, what is running out,
 * what expires. Every number is derived from the same records the other
 * screens write; nothing here is stored twice.
 */
export const ReportsPanel = () => {
  const { data } = usePharmacy()
  const { t } = useLingui()
  const [period, setPeriod] = useState<Period>('30d')
  const start = periodStart(period)
  const inPeriod = (iso: string) => start === null || localDayKey(iso) >= start

  const paidSales = data.sales.filter((sale) => sale.status === 'paid' && inPeriod(sale.createdAt))
  const revenueMinor = paidSales.reduce((total, sale) => total + sale.totalMinor, 0)
  const refundsMinor = data.refunds.filter((refund) => inPeriod(refund.refundedAt)).reduce((total, refund) => total + refund.amountMinor, 0)
  const purchasesMinor = data.purchases.filter((purchase) => inPeriod(purchase.receivedAt)).reduce((total, purchase) => total + purchase.totalMinor, 0)
  const dispensings = data.dispensings.filter((dispensing) => inPeriod(dispensing.dispensedAt))
  const averageMinor = paidSales.length === 0 ? 0 : Math.round(revenueMinor / paidSales.length)

  const sold = new Map<string, { name: string; quantity: number; revenueMinor: number }>()
  for (const sale of paidSales) {
    for (const line of sale.lines) {
      if (!line.productId) continue
      const entry = sold.get(line.productId) ?? { name: line.description, quantity: 0, revenueMinor: 0 }
      entry.quantity += line.quantity
      entry.revenueMinor += Math.round(line.quantity * line.unitPriceMinor)
      sold.set(line.productId, entry)
    }
  }
  const topProducts = [...sold.values()].toSorted((a, b) => b.quantity - a.quantity).slice(0, 6)

  const today = todayKey()
  const productName = new Map(data.products.map((product) => [product.id, product.name]))
  const attention = attentionBatches(data, today)
  const lowStock = data.products
    .map((product) => ({ product, available: productAvailable(data, product.id, today) }))
    .filter(({ product, available }) => available <= product.minimumStock)
    .toSorted((a, b) => a.available - b.available)

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <StatChips>
          <StatChip value={formatMoney(revenueMinor, data.pharmacy.currency)} label={<Trans>sales</Trans>} />
          <StatChip value={paidSales.length} label={<Trans>sales counted</Trans>} />
          <StatChip value={formatMoney(averageMinor, data.pharmacy.currency)} label={<Trans>average sale</Trans>} />
          <StatChip value={formatMoney(refundsMinor, data.pharmacy.currency)} label={<Trans>refunded</Trans>} />
          <StatChip value={formatMoney(stockValueMinor(data), data.pharmacy.currency)} label={<Trans>stock value</Trans>} />
        </StatChips>
        <Select
          name="report-period"
          className="toolbar-select"
          value={period}
          onValueChange={setPeriod}
          aria-label={t`Report period`}
          options={[
            { value: 'today', label: t`Today` },
            { value: '7d', label: t`Last 7 days` },
            { value: '30d', label: t`Last 30 days` },
            { value: 'all', label: t`All time` },
          ]}
        />
      </div>

      <div className="dashboard-grid">
        <Panel title={t`Top products`} description={t`By quantity sold in the selected period.`}>
          {topProducts.length === 0 ? (
            <p className="empty-state">
              <Trans>No sales in this period.</Trans>
            </p>
          ) : (
            <ul className="pharmacy-rows">
              {topProducts.map((product) => (
                <li key={product.name}>
                  <span className="cell-stack">
                    <strong>{product.name}</strong>
                    <span className="cell-sub">
                      {formatQuantity(product.quantity)} <Trans>sold</Trans>
                    </span>
                  </span>
                  <span>{formatMoney(product.revenueMinor, data.pharmacy.currency)}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="form-hint mt-3">
            <Trans>Purchases in this period</Trans>: {formatMoney(purchasesMinor, data.pharmacy.currency)} · <Trans>dispensing records</Trans>: {dispensings.length}
          </p>
        </Panel>

        <Panel title={t`Expiry watch`} description={t`Batches expired or expiring within three months.`}>
          {attention.length === 0 ? (
            <p className="empty-state">
              <Trans>No batch is near expiry.</Trans>
            </p>
          ) : (
            <ul className="pharmacy-rows">
              {attention.slice(0, 8).map(({ batch, remaining, expired }) => (
                <li key={batch.id}>
                  <span className="cell-stack">
                    <strong>{productName.get(batch.productId) ?? batch.batchNumber}</strong>
                    <span className="cell-sub">
                      {batch.batchNumber} · {formatQuantity(remaining)} <Trans>left</Trans>
                    </span>
                  </span>
                  <span className="flex items-center gap-2">
                    <ExpiryText expiry={batch.expiryDate} today={today} />
                    {expired && (
                      <Pill tone="bad">
                        <Trans>Expired</Trans>
                      </Pill>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title={t`Low stock`} description={t`At or below the product's minimum.`}>
          {lowStock.length === 0 ? (
            <p className="empty-state">
              <Trans>Everything is above its minimum.</Trans>
            </p>
          ) : (
            <ul className="pharmacy-rows">
              {lowStock.slice(0, 8).map(({ product, available }) => (
                <li key={product.id}>
                  <span className="cell-stack">
                    <strong>{product.name}</strong>
                    <span className="cell-sub">
                      {formatQuantity(available)} {product.unit} <Trans>left</Trans> · <Trans>minimum</Trans> {product.minimumStock}
                    </span>
                  </span>
                  <Pill tone={available <= 0 ? 'bad' : 'warn'} dot>
                    {available <= 0 ? <Trans>Out</Trans> : <Trans>Low</Trans>}
                  </Pill>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title={t`Stock health`} description={t`What the ledger currently holds.`}>
          <ul className="pharmacy-rows">
            <li>
              <span>
                <Trans>Batches with stock</Trans>
              </span>
              <strong>{data.batches.filter((batch) => batchRemaining(data.stockMovements, batch.id) > 0).length}</strong>
            </li>
            <li>
              <span>
                <Trans>Stock movements recorded</Trans>
              </span>
              <strong>{data.stockMovements.length}</strong>
            </li>
            <li>
              <span>
                <Trans>Supplier invoices received</Trans>
              </span>
              <strong>{data.purchases.length}</strong>
            </li>
            <li>
              <span>
                <Trans>Bills issued</Trans>
              </span>
              <strong>{data.sales.length}</strong>
            </li>
            <li>
              <span>
                <Trans>Refunds recorded</Trans>
              </span>
              <strong>{data.refunds.length}</strong>
            </li>
          </ul>
        </Panel>
      </div>
    </>
  )
}
