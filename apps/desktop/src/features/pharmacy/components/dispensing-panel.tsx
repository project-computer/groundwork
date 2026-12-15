import { useRef, useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { AddIcon } from '@solar-icons/react/linear/add'
import { ClipboardListIcon } from '@solar-icons/react/linear/clipboard-list'
import { TestTubeIcon } from '@solar-icons/react/linear/test-tube'
import { usePharmacy } from '@/app/store/pharmacy-store'
import type { Dispensing, PharmacyPrescription, Product, Sale } from '@/shared/domain/pharmacy-document'
import { formatDate, formatMoney, formatTime } from '@/shared/lib/format'
import { Button } from '@/shared/ui/button'
import { Input } from '@/shared/ui/input'
import { DataTable } from '@/shared/ui/patterns/data-table'
import { EmptyState, Panel } from '@/shared/ui/patterns/fields'
import { Select } from '@/shared/ui/select'
import { PrescriptionDialog } from './prescription-dialog'
import { SaleDetailDialog } from './sale-dialogs'
import { usePharmacySubmit } from './use-pharmacy-submit'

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
 * What was prescribed versus what was supplied. A prescription is recorded at
 * the pharmacy; a dispensing moves stock exactly once; a bill is a third
 * record created from it on demand.
 */
export const DispensingPanel = () => {
  const { data, dispatch } = usePharmacy()
  const { t } = useLingui()
  const [drafts, setDrafts] = useState<Record<string, LineDraft>>({})
  const [detail, setDetail] = useState<Sale | null>(null)
  const [recording, setRecording] = useState(false)
  // Which prescription's drafts an accepted dispense clears; a refused one
  // (insufficient stock, over-dispense) keeps them and shows why (BUG-04).
  const clearingRef = useRef<string[]>([])
  const { submit, error: rejection } = usePharmacySubmit(() => {
    const clearing = clearingRef.current
    clearingRef.current = []
    if (clearing.length > 0) {
      setDrafts((current) => {
        const next = { ...current }
        for (const lineId of clearing) delete next[lineId]
        return next
      })
    }
  })
  const productName = new Map(data.products.map((product) => [product.id, product.name]))

  const dispensedFor = (prescriptionLineId: string) =>
    data.dispensings.reduce((total, dispensing) => total + dispensing.lines.filter((line) => line.prescriptionLineId === prescriptionLineId).reduce((sum, line) => sum + line.quantity, 0), 0)

  const draftFor = (lineId: string, medication: string, outstanding: number): LineDraft =>
    drafts[lineId] ?? { productId: suggestedProduct(medication, data.products)?.id ?? '', quantity: String(outstanding > 0 ? outstanding : 1) }

  const pending = data.prescriptions
    .map((prescription) => {
      const lines = prescription.lines.filter((line) => {
        const prescribed = prescribedQuantity(line.quantity)
        const dispensed = dispensedFor(line.id)
        return prescribed === null ? dispensed === 0 : dispensed < prescribed
      })
      return { prescription, lines }
    })
    .filter(({ lines }) => lines.length > 0)

  const dispense = (prescription: PharmacyPrescription, bill: boolean) => {
    const lines = prescription.lines.flatMap((line) => {
      const prescribed = prescribedQuantity(line.quantity)
      const outstanding = prescribed === null ? 1 : Math.max(0, prescribed - dispensedFor(line.id))
      const draft = draftFor(line.id, line.medication, outstanding)
      const quantity = Number(draft.quantity)
      if (!draft.productId || !(quantity > 0)) return []
      return [{ productId: draft.productId, quantity, prescriptionLineId: line.id }]
    })
    if (lines.length === 0) return
    clearingRef.current = prescription.lines.map((line) => line.id)
    submit({ type: 'dispensePrescription', prescriptionId: prescription.id, lines, bill })
  }

  const history = [...data.dispensings].toSorted((a, b) => b.dispensedAt.localeCompare(a.dispensedAt))
  const prescriptionById = new Map(data.prescriptions.map((prescription) => [prescription.id, prescription]))

  return (
    <>
      <div className="table-toolbar">
        <span className="form-hint mr-auto">
          {pending.length} <Trans>prescriptions to supply</Trans> · {history.length} <Trans>dispensed</Trans>
        </span>
        <Button type="button" onClick={() => setRecording(true)} disabled={data.products.length === 0} data-testid="new-prescription">
          <AddIcon size={16} aria-hidden /> <Trans>New prescription</Trans>
        </Button>
      </div>

      {data.products.length === 0 && (
        <p className="form-hint">
          <Trans>Add products to the catalog before dispensing.</Trans>
        </p>
      )}

      {rejection && (
        <p className="form-hint is-bad" role="alert">
          {rejection}
        </p>
      )}

      {pending.length === 0 ? (
        <EmptyState
          icon={<ClipboardListIcon size={16} />}
          title={<Trans>Nothing left to dispense</Trans>}
          hint={<Trans>Record a prescription and it appears here until its quantities are supplied.</Trans>}
          action={data.products.length > 0 ? <Button type="button" onClick={() => setRecording(true)}><Trans>New prescription</Trans></Button> : undefined}
        />
      ) : (
        pending.map(({ prescription, lines }) => (
          <Panel
            key={prescription.id}
            title={`${prescription.patientName}${prescription.species ? ` · ${prescription.species}` : ''} · ${formatDate(prescription.createdAt)}`}
            description={prescription.prescriberName ? t`Prescribed by ${prescription.prescriberName}` : t`Choose the product supplied for each row.`}
          >
            <ul className="pharmacy-rows">
              {lines.map((line) => {
                const prescribed = prescribedQuantity(line.quantity)
                const dispensed = dispensedFor(line.id)
                const outstanding = prescribed === null ? 0 : Math.max(0, prescribed - dispensed)
                const draft = draftFor(line.id, line.medication, outstanding)
                return (
                  <li key={line.id} className="pharmacy-dispense-row">
                    <div className="cell-stack">
                      <strong>{line.medication}</strong>
                      <span className="cell-sub">{[line.dose, line.route, line.frequency, line.duration].filter(Boolean).join(' · ') || t`No directions recorded`}</span>
                      <span className="cell-sub">
                        {line.quantity ? <Trans>Prescribed {line.quantity}</Trans> : <Trans>No quantity prescribed</Trans>}
                        {dispensed > 0 && (
                          <>
                            {' '}
                            · <Trans>Dispensed {dispensed}</Trans>
                          </>
                        )}
                      </span>
                    </div>
                    <div className="pharmacy-dispense-inputs">
                      <Select
                        aria-label={t`Product supplied for ${line.medication}`}
                        value={draft.productId}
                        onValueChange={(productId) => setDrafts((current) => ({ ...current, [line.id]: { ...draft, productId } }))}
                        options={data.products.map((product) => ({ value: product.id, label: product.name }))}
                      />
                      <Input
                        aria-label={t`Quantity supplied for ${line.medication}`}
                        type="number"
                        min="0"
                        // Never offer more than the prescription still owes
                        // (BUG-07 presentation clamp; the reducer refuses
                        // over-dispensing regardless).
                        max={prescribed !== null ? outstanding : undefined}
                        step="any"
                        value={draft.quantity}
                        onChange={(event) => {
                          const raw = event.target.value
                          const typed = Number(raw)
                          const quantity =
                            prescribed !== null && Number.isFinite(typed) && typed > outstanding ? String(outstanding) : raw
                          setDrafts((current) => ({ ...current, [line.id]: { ...draft, quantity } }))
                        }}
                      />
                    </div>
                  </li>
                )
              })}
            </ul>
            <div className="panel-footer">
              <Button variant="outline" type="button" onClick={() => dispense(prescription, false)}>
                <TestTubeIcon size={15} aria-hidden /> <Trans>Dispense</Trans>
              </Button>
              <Button type="button" onClick={() => dispense(prescription, true)}>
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
          const prescription = prescriptionById.get(dispensing.prescriptionId)
          const sale = dispensing.saleId ? data.sales.find((row) => row.id === dispensing.saleId) : undefined
          const value = dispensing.lines.reduce((total, line) => total + Math.round(line.quantity * line.unitPriceMinor), 0)
          return (
            <div key={dispensing.id} role="row" className="table-row">
              <span role="cell">
                {formatDate(dispensing.dispensedAt)} · {formatTime(dispensing.dispensedAt)}
              </span>
              <span role="cell">{prescription?.patientName ?? '—'}</span>
              <span role="cell">{dispensing.lines.map((line) => productName.get(line.productId) ?? line.productId).join(', ')}</span>
              <span role="cell">{formatMoney(value, data.pharmacy.currency)}</span>
              <span role="cell">
                {sale ? (
                  <Button size="xs" variant="ghost" type="button" onClick={() => setDetail(sale)}>
                    {sale.number}
                  </Button>
                ) : (
                  <Button size="xs" variant="outline" type="button" onClick={() => dispatch({ type: 'dispensingBill', dispensingId: dispensing.id })}>
                    <Trans>Create bill</Trans>
                  </Button>
                )}
              </span>
              <span role="cell" />
            </div>
          )
        })}
      </DataTable>

      {recording && <PrescriptionDialog onClose={() => setRecording(false)} />}
      {detail && <SaleDetailDialog sale={detail} onClose={() => setDetail(null)} />}
    </>
  )
}
