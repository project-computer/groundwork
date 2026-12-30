import { Trans, useLingui } from '@lingui/react/macro'
import { AddIcon } from '@solar-icons/react/linear/add'
import { CartLargeIcon } from '@solar-icons/react/linear/cart-large'
import { CloudIcon } from '@solar-icons/react/linear/cloud'
import { DangerTriangleIcon } from '@solar-icons/react/linear/danger-triangle'
import { PillIcon } from '@solar-icons/react/linear/pill'
import { usePharmacy } from '@/app/store/pharmacy-store'
import { attentionBatches, productAvailable, stockValueMinor } from '@/shared/domain/pharmacy'
import { salePaidMinor } from '@/shared/domain/billing'
import { formatDate, formatExpiry, formatMoney, formatQuantity, stockMovementLabel, todayKey } from '@/shared/lib/format'
import { Button } from '@/shared/ui/button'
import { EmptyState, Panel, Pill, StatChip, StatChips } from '@/shared/ui/patterns/fields'
import { licenseProfileStatus } from '../license-profile'

interface PharmacyOverviewProps {
  onAddProduct: () => void
  onReceive: () => void
  onOpenTab: (tab: 'products' | 'inventory' | 'purchasing' | 'suppliers') => void
}

/**
 * The pharmacy landing: what the store has, what needs a hand, and the next
 * action. Deliberately operational, not an analytics wall.
 */
export const PharmacyOverview = ({ onAddProduct, onReceive, onOpenTab }: PharmacyOverviewProps) => {
  const { data } = usePharmacy()
  const { t } = useLingui()
  const today = todayKey()
  const currency = data.pharmacy.currency

  const available = new Map(data.products.map((product) => [product.id, productAvailable(data, product.id, today)]))
  const outOfStock = data.products.filter((product) => (available.get(product.id) ?? 0) <= 0)
  const lowStock = data.products.filter((product) => {
    const quantity = available.get(product.id) ?? 0
    return quantity > 0 && quantity <= product.minimumStock
  })
  const attention = attentionBatches(data, today)
  const totalUnits = data.stockMovements.reduce((total, movement) => total + movement.quantityDelta, 0)
  const classified = data.products.filter((product) => product.regulatory !== 'unclassified').length
  const productName = new Map(data.products.map((product) => [product.id, product.name]))
  const recent = [...data.stockMovements].toSorted((a, b) => b.occurredAt.localeCompare(a.occurredAt)).slice(0, 5)
  const paidToday = data.sales.filter((sale) => sale.status === 'paid' && sale.closedAt?.startsWith(today))
  const salesTodayMinor = paidToday.reduce((total, sale) => total + sale.totalMinor, 0)
  const openBills = data.sales.filter((sale) => sale.status === 'open')
  const pendingMinor = openBills.reduce((total, sale) => total + (sale.totalMinor - salePaidMinor(sale)), 0)
  const expiredCount = attention.filter((row) => row.expired).length
  const licenseStatus = licenseProfileStatus(data.pharmacy.license, today)

  const attentionRows = [
    ...outOfStock.map((product) => ({ key: `out-${product.id}`, title: product.name, detail: t`No available stock`, tone: 'bad' as const })),
    ...lowStock.map((product) => ({
      key: `low-${product.id}`,
      title: product.name,
      detail: t`${formatQuantity(available.get(product.id) ?? 0)} ${product.unit} left · minimum ${product.minimumStock}`,
      tone: 'warn' as const,
    })),
    ...attention.map(({ batch, remaining, expired }) => ({
      key: `expiry-${batch.id}`,
      title: productName.get(batch.productId) ?? batch.batchNumber,
      detail: `${batch.batchNumber} · ${formatExpiry(batch.expiryDate)} · ${formatQuantity(remaining)}`,
      tone: expired ? ('bad' as const) : ('warn' as const),
    })),
  ].slice(0, 8)

  return (
    <>
      <StatChips>
        <StatChip value={data.products.length} label={<Trans>products</Trans>} />
        <StatChip value={formatQuantity(totalUnits)} label={<Trans>units on hand</Trans>} />
        <StatChip value={formatMoney(stockValueMinor(data), currency)} label={<Trans>stock value</Trans>} />
        <StatChip value={lowStock.length + outOfStock.length} label={<Trans>need stock attention</Trans>} />
        <StatChip value={attention.length} label={<Trans>expiry alerts</Trans>} />
      </StatChips>

      {data.products.length === 0 ? (
        <EmptyState
          icon={<PillIcon size={16} />}
          title={<Trans>Your pharmacy catalog is empty</Trans>}
          hint={<Trans>Add the first product, then receive supplier stock to start the shared stock ledger.</Trans>}
          action={
            <Button type="button" onClick={onAddProduct}>
              <AddIcon size={16} aria-hidden /> <Trans>Add product</Trans>
            </Button>
          }
        />
      ) : (
        <div className="dashboard-grid">
          <Panel title={t`Today`} description={t`What the counter has done since midnight.`}>
            <ul className="pharmacy-rows">
              <li>
                <span>
                  <Trans>Sales</Trans>
                </span>
                <strong>{formatMoney(salesTodayMinor, currency)}</strong>
              </li>
              <li>
                <span>
                  <Trans>Completed transactions</Trans>
                </span>
                <strong>{paidToday.length}</strong>
              </li>
              <li>
                <span className="cell-stack">
                  <strong>
                    <Trans>Pending payments</Trans>
                  </strong>
                  <span className="cell-sub">
                    {openBills.length} <Trans>open bills</Trans>
                  </span>
                </span>
                <strong>{formatMoney(pendingMinor, currency)}</strong>
              </li>
              <li>
                <span>
                  <Trans>Expired stock</Trans>
                </span>
                {expiredCount > 0 ? (
                  <Pill tone="bad" dot>
                    {expiredCount} <Trans>batches</Trans>
                  </Pill>
                ) : (
                  <Pill tone="ok" dot>
                    <Trans>None</Trans>
                  </Pill>
                )}
              </li>
            </ul>
          </Panel>

          <Panel
            title={t`Needs attention`}
            description={t`Low stock, out-of-stock and expiry risks, soonest first.`}
            action={
              <Button variant="ghost" size="sm" type="button" onClick={() => onOpenTab('inventory')}>
                <Trans>Inventory</Trans>
              </Button>
            }
          >
            {attentionRows.length === 0 ? (
              <p className="empty-state">
                <Trans>Nothing needs attention right now.</Trans>
              </p>
            ) : (
              <ul className="pharmacy-rows">
                {attentionRows.map((row) => (
                  <li key={row.key}>
                    <span className="cell-stack">
                      <strong>{row.title}</strong>
                      <span className="cell-sub">{row.detail}</span>
                    </span>
                    <Pill tone={row.tone} dot>
                      {row.tone === 'bad' ? <Trans>Action needed</Trans> : <Trans>Check soon</Trans>}
                    </Pill>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel
            title={t`Recent stock movements`}
            description={t`Every change comes from a purchase, sale, dispensing or adjustment.`}
            action={
              <Button variant="ghost" size="sm" type="button" onClick={() => onOpenTab('inventory')}>
                <Trans>View stock</Trans>
              </Button>
            }
          >
            {recent.length === 0 ? (
              <p className="empty-state">
                <Trans>No stock movements yet.</Trans>
              </p>
            ) : (
              <ul className="pharmacy-rows">
                {recent.map((movement) => (
                  <li key={movement.id}>
                    <span className="cell-stack">
                      <strong>{productName.get(movement.productId) ?? movement.productId}</strong>
                      <span className="cell-sub">
                        {stockMovementLabel[movement.type]} · {formatDate(movement.occurredAt)}
                      </span>
                    </span>
                    <strong className={movement.quantityDelta > 0 ? 'text-primary' : 'text-destructive'}>
                      {movement.quantityDelta > 0 ? '+' : ''}
                      {formatQuantity(movement.quantityDelta)}
                    </strong>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title={t`Quick actions`} description={t`The two tasks that keep the store accurate.`}>
            <div className="flex flex-wrap gap-2">
              <Button type="button" onClick={onReceive}>
                <CartLargeIcon size={16} aria-hidden /> <Trans>Receive stock</Trans>
              </Button>
              <Button variant="outline" type="button" onClick={onAddProduct}>
                <AddIcon size={16} aria-hidden /> <Trans>Add product</Trans>
              </Button>
              <Button variant="ghost" type="button" onClick={() => onOpenTab('suppliers')}>
                <Trans>Manage suppliers</Trans>
              </Button>
            </div>
            <p className="form-hint mt-3">
              <CloudIcon size={14} aria-hidden /> <Trans>Local device · cloud sync is not configured.</Trans>
            </p>
          </Panel>

          <Panel title={t`Pharmacy setup`} description={t`What is configured, and what still needs the license holder.`}>
            <ul className="pharmacy-rows">
              <li>
                <span className="cell-stack">
                  <strong>
                    <Trans>Regulatory classification</Trans>
                  </strong>
                  <span className="cell-sub">
                    {classified}/{data.products.length} <Trans>products classified</Trans>
                  </span>
                </span>
                {classified === data.products.length ? (
                  <Pill tone="ok">
                    <Trans>Recorded</Trans>
                  </Pill>
                ) : (
                  <Pill tone="warn" dot>
                    <Trans>Incomplete</Trans>
                  </Pill>
                )}
              </li>
              <li>
                <span className="cell-stack">
                  <strong>
                    <Trans>ข.ย.3 license profile</Trans>
                  </strong>
                  <span className="cell-sub">
                    <Trans>Premises, documents and responsible practitioner.</Trans>
                  </span>
                </span>
                {licenseStatus === 'missing' ? (
                  <Pill tone="muted">
                    <Trans>Not configured</Trans>
                  </Pill>
                ) : licenseStatus === 'incomplete' ? (
                  <Pill tone="warn" dot>
                    <Trans>Incomplete</Trans>
                  </Pill>
                ) : (
                  <Pill tone="ok">
                    <Trans>Recorded</Trans>
                  </Pill>
                )}
              </li>
              <li>
                <span className="cell-stack">
                  <strong>
                    <Trans>Cloud sync</Trans>
                  </strong>
                  <span className="cell-sub">
                    <Trans>This document lives on this device.</Trans>
                  </span>
                </span>
                <Pill tone="muted">
                  <Trans>Not configured</Trans>
                </Pill>
              </li>
            </ul>
            <p className="form-hint mt-3">
              <DangerTriangleIcon size={14} aria-hidden />{' '}
              <Trans>Recording a classification does not make the pharmacy compliant. Validate ข.ย.3 products, premises and records with the authority.</Trans>
            </p>
          </Panel>
        </div>
      )}
    </>
  )
}
