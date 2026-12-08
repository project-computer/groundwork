import { useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { BillListIcon } from '@solar-icons/react/linear/bill-list'
import { usePharmacy } from '@/app/store/pharmacy-store'
import { salePaidMinor } from '@/shared/domain/billing'
import type { Sale, SaleStatus } from '@/shared/domain/pharmacy-document'
import { formatDate, formatMoney, todayKey } from '@/shared/lib/format'
import { DataTable, TableRow } from '@/shared/ui/patterns/data-table'
import { EmptyState, StatChip, StatChips } from '@/shared/ui/patterns/fields'
import { Select } from '@/shared/ui/select'
import { BillStatusPill, PaymentStatusPill, SaleDetailDialog } from './sale-dialogs'

type BillFilter = 'all' | SaleStatus

/**
 * Money side of the pharmacy: every bill, what was paid and what came back.
 * Refunds never rewrite the original sale; payments and refunds are appended
 * records and the bill keeps its history.
 */
export const BillingPanel = () => {
  const { data } = usePharmacy()
  const { t } = useLingui()
  const [filter, setFilter] = useState<BillFilter>('all')
  const [detail, setDetail] = useState<Sale | null>(null)
  const today = todayKey()

  const bills = [...data.sales].filter((sale) => filter === 'all' || sale.status === filter).toSorted((a, b) => b.createdAt.localeCompare(a.createdAt))
  const openBills = data.sales.filter((sale) => sale.status === 'open')
  const paidToday = data.sales.filter((sale) => sale.status === 'paid' && sale.closedAt?.startsWith(today))
  const refundedTotal = data.refunds.reduce((total, refund) => total + refund.amountMinor, 0)
  const saleNumber = new Map(data.sales.map((sale) => [sale.id, sale.number]))

  return (
    <>
      <StatChips>
        <StatChip value={openBills.length} label={<Trans>open bills</Trans>} />
        <StatChip value={paidToday.length} label={<Trans>paid today</Trans>} />
        <StatChip value={formatMoney(paidToday.reduce((total, sale) => total + salePaidMinor(sale), 0), data.pharmacy.currency)} label={<Trans>collected today</Trans>} />
        <StatChip value={formatMoney(refundedTotal, data.pharmacy.currency)} label={<Trans>refunded</Trans>} />
      </StatChips>

      <div className="table-toolbar">
        <Select
          name="bill-filter"
          className="toolbar-select"
          value={filter}
          onValueChange={setFilter}
          aria-label={t`Filter bills`}
          options={[
            { value: 'all', label: t`All bills` },
            { value: 'open', label: t`Open` },
            { value: 'paid', label: t`Paid` },
            { value: 'voided', label: t`Voided` },
          ]}
        />
      </div>

      <DataTable
        className="bills-table"
        columns={[t`Bill`, t`Date`, t`Kind`, t`Customer`, t`Total`, t`Bill`, t`Payment`, null]}
        isEmpty={bills.length === 0}
        empty={<EmptyState icon={<BillListIcon size={16} />} title={<Trans>No bills yet</Trans>} hint={<Trans>A sale at the counter or a billed dispensing appears here.</Trans>} />}
      >
        {bills.map((sale) => (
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

      <DataTable
        className="refunds-table"
        columns={[t`Bill`, t`Refunded`, t`Amount`, t`Reason`, t`Stock`]}
        isEmpty={data.refunds.length === 0}
        empty={<EmptyState icon={<BillListIcon size={16} />} title={<Trans>No refunds</Trans>} hint={<Trans>A refund keeps the original sale and records why the money went back.</Trans>} />}
      >
        {data.refunds.map((refund) => (
          <div key={refund.id} role="row" className="table-row">
            <span role="cell" className="mono">
              {saleNumber.get(refund.saleId) ?? refund.saleId}
            </span>
            <span role="cell">{formatDate(refund.refundedAt)}</span>
            <span role="cell">{formatMoney(refund.amountMinor, data.pharmacy.currency)}</span>
            <span role="cell">{refund.reason}</span>
            <span role="cell">{refund.restocked ? <Trans>Returned</Trans> : <Trans>Not returned</Trans>}</span>
          </div>
        ))}
      </DataTable>

      {detail && <SaleDetailDialog sale={detail} onClose={() => setDetail(null)} />}
    </>
  )
}
