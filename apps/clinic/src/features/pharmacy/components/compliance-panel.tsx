import { useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { DangerTriangleIcon } from '@solar-icons/react/linear/danger-triangle'
import { DownloadIcon } from '@solar-icons/react/linear/download'
import { ShieldCheckIcon } from '@solar-icons/react/linear/shield-check'
import { usePharmacy } from '@/app/store/pharmacy-store'
import { attentionBatches, batchRemaining, expiresWithin, isExpired } from '@/shared/domain/pharmacy'
import { formatDate, formatMoney, formatQuantity, stockMovementLabel, todayKey } from '@/shared/lib/format'
import { Button } from '@/shared/ui/button'
import { Input } from '@/shared/ui/input'
import { DataTable } from '@/shared/ui/patterns/data-table'
import { Field, Panel, Pill } from '@/shared/ui/patterns/fields'

type Section = 'license' | 'registers' | 'audit'

/**
 * Records the pharmacy is expected to keep, in one workspace. It shows what the
 * app knows and what is missing; it does not decide that the pharmacy is
 * compliant, and it invents no statutory form. The license profile lives on the
 * clinic record, and every register is the same data the rest of the app writes.
 */
export const CompliancePanel = () => {
  const { data, dispatch } = usePharmacy()
  const { t } = useLingui()
  const [section, setSection] = useState<Section>('license')
  const license = data.pharmacy.license
  const [licenseNumber, setLicenseNumber] = useState(license?.licenseNumber ?? '')
  const [licenseType, setLicenseType] = useState(license?.licenseType ?? 'ข.ย.3')
  const [practitioner, setPractitioner] = useState(license?.responsiblePractitioner ?? '')
  const [premises, setPremises] = useState(license?.premisesAddress ?? data.pharmacy.address ?? '')
  const [validFrom, setValidFrom] = useState(license?.validFrom ?? '')
  const [validUntil, setValidUntil] = useState(license?.validUntil ?? '')
  const [conditions, setConditions] = useState(license?.conditions ?? '')
  const today = todayKey()

  const saveLicense = () => {
    dispatch({
      type: 'pharmacyUpdate',
      patch: {
        license: {
          licenseNumber: licenseNumber.trim(),
          licenseType: licenseType.trim(),
          responsiblePractitioner: practitioner.trim(),
          premisesAddress: premises.trim(),
          validFrom: validFrom || undefined,
          validUntil: validUntil || undefined,
          conditions: conditions.trim() || undefined,
          updatedAt: new Date().toISOString(),
        },
      },
    })
  }

  const unclassified = data.products.filter((product) => product.regulatory === 'unclassified').length
  const expiredStock = attentionBatches(data, today).filter((row) => row.expired)
  const gaps = [
    !license?.licenseNumber && { key: 'license', tone: 'bad' as const, text: t`License number is not recorded.` },
    !license?.responsiblePractitioner && { key: 'practitioner', tone: 'warn' as const, text: t`No responsible practitioner is recorded.` },
    license?.validUntil && isExpired(license.validUntil, today) && { key: 'expired', tone: 'bad' as const, text: t`The recorded license expired on ${formatDate(license.validUntil)}.` },
    license?.validUntil && !isExpired(license.validUntil, today) && expiresWithin(license.validUntil, today, 3) && { key: 'soon', tone: 'warn' as const, text: t`The recorded license expires within three months.` },
    unclassified > 0 && { key: 'classification', tone: 'warn' as const, text: t`${unclassified} products have no regulatory classification.` },
    expiredStock.length > 0 && { key: 'stock', tone: 'warn' as const, text: t`${expiredStock.length} expired batches still hold stock.` },
  ].filter((gap): gap is { key: string; tone: 'bad' | 'warn'; text: string } => Boolean(gap))

  const exportRecords = () => {
    const payload = {
      format: 'vetcare-compliance',
      version: 1,
      exportedAt: new Date().toISOString(),
      clinic: { id: data.pharmacy.id, name: data.pharmacy.name },
      license: data.pharmacy.license ?? null,
      registers: {
        products: data.products,
        suppliers: data.suppliers,
        purchases: data.purchases,
        batches: data.batches,
        stockMovements: data.stockMovements,
        dispensings: data.dispensings,
        sales: data.sales,
        refunds: data.refunds,
      },
      audit: data.audit,
    }
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `vetcare-compliance-${today}.json`
    document.body.append(anchor)
    anchor.click()
    anchor.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 0)
    // The export itself is an event worth keeping in the trail.
    dispatch({
      type: 'auditRecord',
      action: 'compliance.export',
      entityType: 'clinic',
      entityId: data.pharmacy.id,
      summary: `Exported compliance records (${data.sales.length} sales, ${data.purchases.length} purchases, ${data.dispensings.length} dispensings).`,
    })
  }

  const supplierName = new Map(data.suppliers.map((supplier) => [supplier.id, supplier.name]))
  const patientName = new Map(data.prescriptions.map((prescription) => [prescription.id, prescription.patientName]))
  const productName = new Map(data.products.map((product) => [product.id, product.name]))

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="segmented" role="group" aria-label={t`Compliance sections`}>
          <button type="button" aria-pressed={section === 'license'} className={section === 'license' ? 'active' : ''} onClick={() => setSection('license')}>
            <Trans>License profile</Trans>
          </button>
          <button type="button" aria-pressed={section === 'registers'} className={section === 'registers' ? 'active' : ''} onClick={() => setSection('registers')}>
            <Trans>Registers</Trans>
          </button>
          <button type="button" aria-pressed={section === 'audit'} className={section === 'audit' ? 'active' : ''} onClick={() => setSection('audit')}>
            <Trans>Audit history</Trans>
          </button>
        </div>
        <Button variant="outline" type="button" onClick={exportRecords} data-testid="compliance-export">
          <DownloadIcon size={15} aria-hidden /> <Trans>Export records</Trans>
        </Button>
      </div>

      {section === 'license' && (
        <div className="dashboard-grid">
          <Panel title={t`License profile`} description={t`The license this pharmacy operates under, its premises and its responsible practitioner.`}>
            <div className="form-grid">
              <Field label={t`License number`} htmlFor="license-number">
                <Input id="license-number" name="license-number" autoComplete="off" value={licenseNumber} onChange={(event) => setLicenseNumber(event.target.value)} />
              </Field>
              <Field label={t`License type`} htmlFor="license-type">
                <Input id="license-type" name="license-type" autoComplete="off" value={licenseType} onChange={(event) => setLicenseType(event.target.value)} />
              </Field>
              <Field label={t`Responsible practitioner`} htmlFor="license-practitioner">
                <Input id="license-practitioner" name="license-practitioner" autoComplete="off" value={practitioner} onChange={(event) => setPractitioner(event.target.value)} />
              </Field>
              <Field label={t`Premises address`} htmlFor="license-premises">
                <Input id="license-premises" name="license-premises" autoComplete="street-address" value={premises} onChange={(event) => setPremises(event.target.value)} />
              </Field>
              <Field label={t`Valid from`} htmlFor="license-from">
                <Input id="license-from" name="license-from" type="date" value={validFrom} onChange={(event) => setValidFrom(event.target.value)} />
              </Field>
              <Field label={t`Valid until`} htmlFor="license-until">
                <Input id="license-until" name="license-until" type="date" value={validUntil} onChange={(event) => setValidUntil(event.target.value)} />
              </Field>
            </div>
            <Field label={t`Conditions and notes`} htmlFor="license-conditions">
              <Input id="license-conditions" name="license-conditions" autoComplete="off" value={conditions} onChange={(event) => setConditions(event.target.value)} />
            </Field>
            <div className="data-actions">
              <Button type="button" onClick={saveLicense} data-testid="save-license">
                <Trans>Save license profile</Trans>
              </Button>
              {license?.updatedAt && (
                <span className="form-hint">
                  <Trans>Updated {formatDate(license.updatedAt)}</Trans>
                </span>
              )}
            </div>
          </Panel>

          <Panel title={t`What needs attention`} description={t`Missing information, not a compliance verdict.`}>
            {gaps.length === 0 ? (
              <p className="flex items-center gap-2 text-sm">
                <ShieldCheckIcon size={16} aria-hidden className="text-primary" />
                <Trans>Nothing is missing from the recorded profile.</Trans>
              </p>
            ) : (
              <ul className="pharmacy-rows">
                {gaps.map((gap) => (
                  <li key={gap.key}>
                    <span className="cell-stack">
                      <span className="flex items-center gap-2">
                        <DangerTriangleIcon size={14} aria-hidden />
                        <strong>{gap.text}</strong>
                      </span>
                    </span>
                    <Pill tone={gap.tone}>{gap.tone === 'bad' ? <Trans>Missing</Trans> : <Trans>Check</Trans>}</Pill>
                  </li>
                ))}
              </ul>
            )}
            <p className="form-hint mt-3">
              <Trans>Recording a license here does not make the pharmacy compliant. Validate permitted products, packaging, labeling, premises and records with the ข.ย.3 authority.</Trans>
            </p>
          </Panel>
        </div>
      )}

      {section === 'registers' && (
        <>
          <DataTable
            className="register-purchases-table"
            columns={[t`Received`, t`Supplier`, t`Invoice`, t`Lines`, t`Total`]}
            isEmpty={data.purchases.length === 0}
            empty={<p className="empty-state"><Trans>No purchases recorded.</Trans></p>}
          >
            {data.purchases.map((purchase) => (
              <div key={purchase.id} role="row" className="table-row">
                <span role="cell">{formatDate(purchase.receivedAt)}</span>
                <span role="cell">{supplierName.get(purchase.supplierId) ?? '—'}</span>
                <span role="cell" className="mono">{purchase.invoiceNumber}</span>
                <span role="cell">{purchase.lines.length}</span>
                <span role="cell">{formatMoney(purchase.totalMinor, data.pharmacy.currency)}</span>
              </div>
            ))}
          </DataTable>

          <DataTable
            className="register-sales-table"
            columns={[t`Date`, t`Bill`, t`Kind`, t`Total`, t`Status`]}
            isEmpty={data.sales.length === 0}
            empty={<p className="empty-state"><Trans>No sales recorded.</Trans></p>}
          >
            {data.sales.map((sale) => (
              <div key={sale.id} role="row" className="table-row">
                <span role="cell">{formatDate(sale.createdAt)}</span>
                <span role="cell" className="mono">{sale.number}</span>
                <span role="cell">{sale.kind === 'retail' ? <Trans>Retail</Trans> : <Trans>Clinical</Trans>}</span>
                <span role="cell">{formatMoney(sale.totalMinor, data.pharmacy.currency)}</span>
                <span role="cell">{sale.status}</span>
              </div>
            ))}
          </DataTable>

          <DataTable
            className="register-dispensings-table"
            columns={[t`Date`, t`Patient`, t`Items`, t`Bill`]}
            isEmpty={data.dispensings.length === 0}
            empty={<p className="empty-state"><Trans>No dispensing recorded.</Trans></p>}
          >
            {data.dispensings.map((dispensing) => (
              <div key={dispensing.id} role="row" className="table-row">
                <span role="cell">{formatDate(dispensing.dispensedAt)}</span>
                <span role="cell">{patientName.get(dispensing.prescriptionId) ?? '—'}</span>
                <span role="cell">{dispensing.lines.map((line) => productName.get(line.productId) ?? line.productId).join(', ')}</span>
                <span role="cell">{dispensing.saleId ? <Trans>Billed</Trans> : <Trans>Not billed</Trans>}</span>
              </div>
            ))}
          </DataTable>

          <DataTable
            className="register-movements-table"
            columns={[t`Date`, t`Product`, t`Type`, t`Change`]}
            isEmpty={data.stockMovements.length === 0}
            empty={<p className="empty-state"><Trans>No stock movements recorded.</Trans></p>}
          >
            {data.stockMovements.slice(0, 50).map((movement) => (
              <div key={movement.id} role="row" className="table-row">
                <span role="cell">{formatDate(movement.occurredAt)}</span>
                <span role="cell">{productName.get(movement.productId) ?? movement.productId}</span>
                <span role="cell">{stockMovementLabel[movement.type]}</span>
                <span role="cell">{movement.quantityDelta > 0 ? '+' : ''}{formatQuantity(movement.quantityDelta)}</span>
              </div>
            ))}
          </DataTable>
        </>
      )}

      {section === 'audit' && (
        <DataTable className="audit-table" columns={[t`When`, t`Action`, t`Summary`]} isEmpty={data.audit.length === 0} empty={<p className="empty-state"><Trans>No audit events recorded.</Trans></p>}>
          {data.audit.slice(0, 100).map((event) => (
            <div key={event.id} role="row" className="table-row">
              <span role="cell">{formatDate(event.occurredAt)}</span>
              <span role="cell" className="mono">{event.action}</span>
              <span role="cell">{event.summary}</span>
            </div>
          ))}
        </DataTable>
      )}

      <p className="form-hint">
        <Trans>This workspace records what the app knows. Required registers, fields and retention periods must be validated against the current ข.ย.3 requirements; the export is not a statutory report.</Trans>
        {data.batches.length > 0 && <> {t`${data.batches.filter((batch) => batchRemaining(data.stockMovements, batch.id) > 0).length} batches with stock.`}</>}
      </p>
    </>
  )
}
