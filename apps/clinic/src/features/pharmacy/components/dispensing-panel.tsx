import { useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { AltArrowRightIcon } from '@solar-icons/react/linear/alt-arrow-right'
import { ClipboardListIcon } from '@solar-icons/react/linear/clipboard-list'
import { TestTubeIcon } from '@solar-icons/react/linear/test-tube'
import { useClinic } from '@/app/store/store'
import type { Dispensing, Product, Sale, Visit } from '@/shared/domain/types'
import { formatDate, formatMoney, formatTime } from '@/shared/lib/format'
import { Button } from '@/shared/ui/button'
import { Input } from '@/shared/ui/input'
import { DataTable, TableRow } from '@/shared/ui/patterns/data-table'
import { EmptyState, Panel, Pill } from '@/shared/ui/patterns/fields'
import { Select } from '@/shared/ui/select'
import { SaleDetailDialog } from './sale-dialogs'

interface LineDraft {
  productId: string
  quantity: string
}

/** The number in a free-text prescribed quantity ("10 tablets" → 10), if any. */
const prescribedQuantity = (quantity: string | undefined): number | null => {
  const match = quantity?.match(/\d+(\.\d+)?/)
  if (!match) return null
  const value = Number(match[0])
  return Number.isFinite(value) ? value : null
}

/** Best-effort product match for a free-text RX row; the user always confirms. */
const suggestedProduct = (medication: string, products: Product[]): Product | undefined => {
  const needle = medication.trim().toLowerCase()
  if (!needle) return undefined
  return (
    products.find((product) => product.name.toLowerCase() === needle) ??
    products.find((product) => product.name.toLowerCase().includes(needle) || needle.includes(product.name.toLowerCase())) ??
    products.find((product) => product.activeIngredient !== undefined && needle.includes(product.activeIngredient.toLowerCase()))
  )
}

/**
 * What was prescribed versus what was supplied. The visit's RX rows are the
 * prescription; a dispensing is a separate record that moves stock exactly
 * once, and a bill is a third record created from it on demand.
 */
export const DispensingPanel = () => {
  const { data, dispatch } = useClinic()
  const { t } = useLingui()
  const [drafts, setDrafts] = useState<Record<string, LineDraft>>({})
  const [detail, setDetail] = useState<Sale | null>(null)
  const patientName = new Map(data.patients.map((patient) => [patient.id, patient.name]))
  const productName = new Map(data.products.map((product) => [product.id, product.name]))

  const dispensedFor = (prescriptionItemId: string) =>
    data.dispensings.reduce((total, dispensing) => total + dispensing.lines.filter((line) => line.prescriptionItemId === prescriptionItemId).reduce((sum, line) => sum + line.quantity, 0), 0)

  const draftFor = (itemId: string, medication: string, outstanding: number): LineDraft =>
    drafts[itemId] ?? { productId: suggestedProduct(medication, data.products)?.id ?? '', quantity: String(outstanding > 0 ? outstanding : 1) }

  const pending = data.visits
    .map((visit) => {
      const items = visit.rx.items.filter((item) => {
        const prescribed = prescribedQuantity(item.quantity)
        const dispensed = dispensedFor(item.id)
        return prescribed === null ? dispensed === 0 : dispensed < prescribed
      })
      return { visit, items }
    })
    .filter(({ items }) => items.length > 0)

  const dispense = (visit: Visit, bill: boolean) => {
    const lines = visit.rx.items.flatMap((item) => {
      const prescribed = prescribedQuantity(item.quantity)
      const outstanding = prescribed === null ? 1 : Math.max(0, prescribed - dispensedFor(item.id))
      const draft = draftFor(item.id, item.medication, outstanding)
      const quantity = Number(draft.quantity)
      if (!draft.productId || !(quantity > 0)) return []
      return [{ productId: draft.productId, quantity, prescriptionItemId: item.id }]
    })
    if (lines.length === 0) return
    dispatch({ type: 'dispenseVisit', visitId: visit.id, lines, bill })
    setDrafts((current) => {
      const next = { ...current }
      for (const item of visit.rx.items) delete next[item.id]
      return next
    })
  }

  const history = [...data.dispensings].toSorted((a, b) => b.dispensedAt.localeCompare(a.dispensedAt))

  return (
    <>
      {data.products.length === 0 && (
        <p className="form-hint">
          <Trans>Add products to the catalog before dispensing.</Trans>
        </p>
      )}

      {pending.length === 0 ? (
        <EmptyState icon={<ClipboardListIcon size={16} />} title={<Trans>Nothing left to dispense</Trans>} hint={<Trans>Prescriptions from visits appear here until their quantities are supplied.</Trans>} />
      ) : (
        pending.map(({ visit, items }) => (
          <Panel key={visit.id} title={`${patientName.get(visit.patientId) ?? visit.patientId} · ${formatDate(visit.openedAt)}`} description={t`Prescription from a visit. Choose the product supplied for each row.`}>
            <ul className="pharmacy-rows">
              {items.map((item) => {
                const prescribed = prescribedQuantity(item.quantity)
                const dispensed = dispensedFor(item.id)
                const outstanding = prescribed === null ? 0 : Math.max(0, prescribed - dispensed)
                const draft = draftFor(item.id, item.medication, outstanding)
                return (
                  <li key={item.id} className="pharmacy-dispense-row">
                    <div className="cell-stack">
                      <strong>{item.medication}</strong>
                      <span className="cell-sub">
                        {[item.dose, item.route, item.frequency, item.duration].filter(Boolean).join(' · ') || t`No directions recorded`}
                      </span>
                      <span className="cell-sub">
                        {item.quantity ? <Trans>Prescribed {item.quantity}</Trans> : <Trans>No quantity prescribed</Trans>}
                        {dispensed > 0 && <> · <Trans>Dispensed {dispensed}</Trans></>}
                      </span>
                    </div>
                    <div className="pharmacy-dispense-inputs">
                      <Select
                        aria-label={t`Product supplied for ${item.medication}`}
                        value={draft.productId}
                        onValueChange={(productId) => setDrafts((current) => ({ ...current, [item.id]: { ...draft, productId } }))}
                        options={data.products.map((product) => ({ value: product.id, label: product.name }))}
                      />
                      <Input
                        aria-label={t`Quantity supplied for ${item.medication}`}
                        type="number"
                        min="0"
                        step="any"
                        value={draft.quantity}
                        onChange={(event) => setDrafts((current) => ({ ...current, [item.id]: { ...draft, quantity: event.target.value } }))}
                      />
                    </div>
                  </li>
                )
              })}
            </ul>
            <div className="panel-footer">
              <Button variant="outline" type="button" onClick={() => dispense(visit, false)} disabled={data.products.length === 0}>
                <TestTubeIcon size={15} aria-hidden /> <Trans>Dispense</Trans>
              </Button>
              <Button type="button" onClick={() => dispense(visit, true)} disabled={data.products.length === 0}>
                <Trans>Dispense & bill</Trans>
              </Button>
            </div>
          </Panel>
        ))
      )}

      <DataTable
        className="dispensing-table"
        columns={[t`Dispensed`, t`Patient`, t`Items`, t`Value`, t`Bill`, null]}
        isEmpty={history.length === 0}
        empty={<EmptyState icon={<TestTubeIcon size={16} />} title={<Trans>No dispensing recorded</Trans>} hint={<Trans>Dispensing moves stock; billing it is a separate step.</Trans>} />}
      >
        {history.map((dispensing: Dispensing) => {
          const sale = dispensing.saleId ? data.sales.find((row) => row.id === dispensing.saleId) : undefined
          const value = dispensing.lines.reduce((total, line) => total + Math.round(line.quantity * line.unitPriceMinor), 0)
          return (
            <TableRow
              key={dispensing.id}
              onActivate={() => {
                if (sale) setDetail(sale)
              }}
            >
              <span>
                {formatDate(dispensing.dispensedAt)} · {formatTime(dispensing.dispensedAt)}
              </span>
              <span>{patientName.get(dispensing.patientId) ?? '—'}</span>
              <span>
                {dispensing.lines.map((line) => productName.get(line.productId) ?? line.productId).join(', ')}
              </span>
              <span>{formatMoney(value, data.clinic.currency)}</span>
              <span>
                {sale ? (
                  <Pill tone={sale.status === 'paid' ? 'ok' : 'info'}>{sale.number}</Pill>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation()
                      dispatch({ type: 'dispensingBill', dispensingId: dispensing.id })
                    }}
                  >
                    <Trans>Create bill</Trans>
                  </Button>
                )}
              </span>
              <span className="row-actions">
                {sale && (
                  <span className="row-icon" aria-hidden>
                    <AltArrowRightIcon size={16} />
                  </span>
                )}
              </span>
            </TableRow>
          )
        })}
      </DataTable>

      {detail && <SaleDetailDialog sale={detail} onClose={() => setDetail(null)} />}
    </>
  )
}
