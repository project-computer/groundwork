import { useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { AddIcon } from '@solar-icons/react/linear/add'
import { AltArrowRightIcon } from '@solar-icons/react/linear/alt-arrow-right'
import { ShopIcon } from '@solar-icons/react/linear/shop'
import { usePharmacy } from '@/app/store/pharmacy-store'
import type { Supplier } from '@/shared/domain/pharmacy-document'
import { Button } from '@/shared/ui/button'
import { DataTable, TableRow } from '@/shared/ui/patterns/data-table'
import { EmptyState } from '@/shared/ui/patterns/fields'
import { SupplierDialog } from './supplier-dialog'

/** Suppliers behind purchases; a supplier row opens its edit dialog. */
export const SuppliersPanel = () => {
  const { data } = usePharmacy()
  const { t } = useLingui()
  const [editing, setEditing] = useState<Supplier | 'new' | null>(null)
  const purchaseCount = (supplierId: string) => data.purchases.filter((purchase) => purchase.supplierId === supplierId).length

  return (
    <>
      <div className="table-toolbar">
        <span className="form-hint mr-auto">
          <Trans>Supplier contacts for receiving stock.</Trans>
        </span>
        <Button type="button" onClick={() => setEditing('new')}>
          <AddIcon size={16} aria-hidden /> <Trans>Add supplier</Trans>
        </Button>
      </div>

      <DataTable
        className="suppliers-table"
        columns={[t`Supplier`, t`Phone`, t`Email`, t`Received invoices`, null]}
        isEmpty={data.suppliers.length === 0}
        empty={
          <EmptyState
            icon={<ShopIcon size={16} />}
            title={<Trans>No suppliers yet</Trans>}
            hint={<Trans>Add the first supplier before receiving stock.</Trans>}
            action={
              <Button type="button" onClick={() => setEditing('new')}>
                <AddIcon size={16} aria-hidden /> <Trans>Add supplier</Trans>
              </Button>
            }
          />
        }
      >
        {data.suppliers.map((supplier) => (
          <TableRow key={supplier.id} onActivate={() => setEditing(supplier)}>
            <span className="cell-stack">
              <strong>{supplier.name}</strong>
              {supplier.address && <span className="cell-sub">{supplier.address}</span>}
            </span>
            <span>{supplier.phone ?? '—'}</span>
            <span>{supplier.email ?? '—'}</span>
            <span>{purchaseCount(supplier.id)}</span>
            <span className="row-actions">
              <span className="row-icon" aria-hidden>
                <AltArrowRightIcon size={16} />
              </span>
            </span>
          </TableRow>
        ))}
      </DataTable>

      {editing !== null && <SupplierDialog supplier={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
    </>
  )
}
