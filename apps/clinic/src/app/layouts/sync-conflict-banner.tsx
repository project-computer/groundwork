import type { ReactNode } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { CloudCrossIcon } from '@solar-icons/react/linear/cloud-cross'
import { useClinic } from '@/app/store/store'
import { CLINIC_STATE_COLLECTIONS, type ClinicState } from '@/shared/domain/types'
import { Button } from '@/shared/ui/button'

/** Human names for the document collections, as translatable elements. */
const collectionLabels = {
  owners: <Trans>Owners</Trans>,
  patients: <Trans>Patients</Trans>,
  appointments: <Trans>Appointments</Trans>,
  visits: <Trans>Visits</Trans>,
  attachments: <Trans>Attachments</Trans>,
  products: <Trans>Products</Trans>,
  suppliers: <Trans>Suppliers</Trans>,
  purchases: <Trans>Purchases</Trans>,
  batches: <Trans>Batches</Trans>,
  stockMovements: <Trans>Stock movements</Trans>,
  dispensings: <Trans>Dispensings</Trans>,
  sales: <Trans>Sales</Trans>,
  refunds: <Trans>Refunds</Trans>,
  audit: <Trans>Audit events</Trans>,
} as const satisfies Record<(typeof CLINIC_STATE_COLLECTIONS)[number], ReactNode>

/** Collections whose record counts differ between the two copies. */
const differingCollections = (local: ClinicState, server: ClinicState) =>
  CLINIC_STATE_COLLECTIONS.filter((key) => local[key].length !== server[key].length)

/**
 * Another device changed the clinic document while this one had unsynced
 * edits. Nothing is merged automatically: the user sees which collections
 * differ and chooses one copy — theirs or the other device's — explicitly.
 */
export const SyncConflictBanner = () => {
  const { data, session, dispatch } = useClinic()
  const { t } = useLingui()
  const conflict = session.syncConflict
  if (session.syncStatus !== 'conflict' || !conflict) return null

  const server = conflict.document
  const differences = server ? differingCollections(data, server) : []

  return (
    <div className="flex flex-col gap-3 mt-3 mx-6 px-3.5 py-3 border border-destructive/50 rounded-xl bg-destructive/10 text-foreground" role="alert" data-testid="sync-conflict-banner">
      <div className="flex items-start gap-2.5">
        <span className="inline-flex mt-0.5 text-destructive">
          <CloudCrossIcon size={16} aria-hidden />
        </span>
        <div className="text-[13px]">
          <strong>
            <Trans>Sync conflict: another device changed the clinic data</Trans>
          </strong>
          <p className="mt-0.5 text-muted-foreground">
            <Trans>This device has changes the server has not seen. Nothing is merged automatically — choose which copy to keep.</Trans>
          </p>
        </div>
      </div>

      {server ? (
        differences.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            <Trans>Both copies hold the same number of records but differ in their details.</Trans>
          </p>
        ) : (
          <ul className="grid grid-cols-2 gap-x-6 gap-y-1 sm:grid-cols-3 text-xs">
            {differences.map((key) => (
              <li key={key} className="flex items-baseline justify-between gap-3 border-b border-destructive/20 py-1">
                <span>{collectionLabels[key]}</span>
                <span className="tabular-nums text-muted-foreground">
                  {t`This device`}: {data[key].length} · {t`Other device`}: {server[key].length}
                </span>
              </li>
            ))}
          </ul>
        )
      ) : (
        <p className="text-xs text-muted-foreground">
          <Trans>The other device's copy could not be fetched. Try again to download it before deciding.</Trans>
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={() => dispatch({ type: 'syncResolve', choice: 'local' })} data-testid="sync-keep-local">
          <Trans>Keep this device's version</Trans>
        </Button>
        <Button variant="outline" type="button" onClick={() => dispatch({ type: 'syncResolve', choice: 'server' })} disabled={!server} data-testid="sync-use-server">
          <Trans>Use the other device's version</Trans>
        </Button>
        <Button variant="ghost" type="button" onClick={() => dispatch({ type: 'syncRequest' })}>
          <Trans>Try again</Trans>
        </Button>
      </div>
    </div>
  )
}
