import { Trans } from '@lingui/react/macro'
import { CloudCrossIcon } from '@solar-icons/react/linear/cloud-cross'
import { useClinic } from '@/app/store/store'
import { Button } from '@/shared/ui/button'

/**
 * The server refused one or more queued changes (Needs review). Row-level sync
 * never merges whole documents: the refused mutations stay listed here until
 * the clinic acknowledges them, while everything else keeps syncing.
 */
export const SyncConflictBanner = () => {
  const { session, dispatch } = useClinic()
  const rejected = session.syncRejected
  if (!rejected || rejected.length === 0) return null

  return (
    <div
      className="flex flex-col gap-3 mt-3 mx-6 px-3.5 py-3 border border-destructive/50 rounded-xl bg-destructive/10 text-foreground"
      role="alert"
      data-testid="sync-conflict-banner"
    >
      <div className="flex items-start gap-2.5">
        <span className="inline-flex mt-0.5 text-destructive">
          <CloudCrossIcon size={16} aria-hidden />
        </span>
        <div className="text-[13px]">
          <strong>
            <Trans>Some changes were not accepted by the sync server</Trans>
          </strong>
          <p className="mt-0.5 text-muted-foreground">
            <Trans>Everything else synced normally. Review the refused changes, then dismiss them to clear this notice.</Trans>
          </p>
        </div>
      </div>

      <ul className="flex flex-col gap-1 text-xs">
        {rejected.map((item) => (
          <li key={item.mutationId} className="flex flex-wrap items-baseline gap-x-2 border-b border-destructive/20 py-1">
            <span className="font-medium">{item.entityType}</span>
            <code className="text-muted-foreground">{item.entityId}</code>
            <span className="text-destructive">{item.code}</span>
            <span className="text-muted-foreground">{item.message}</span>
          </li>
        ))}
      </ul>

      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={() => dispatch({ type: 'syncDiscardRejected' })} data-testid="sync-discard-rejected">
          <Trans>Dismiss refused changes</Trans>
        </Button>
        {rejected.some((item) => item.code === 'VISIT_LOCKED') && (
          <span className="form-hint self-center">
            <Trans>A finalized visit is locked. Open it and add an amendment to record the correction.</Trans>
          </span>
        )}
      </div>
    </div>
  )
}
