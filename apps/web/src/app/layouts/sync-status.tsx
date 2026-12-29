import { Trans } from '@lingui/react/macro'
import { CloudCheckIcon } from '@solar-icons/react/linear/cloud-check'
import { CloudCrossIcon } from '@solar-icons/react/linear/cloud-cross'
import { CloudOffIcon } from '@solar-icons/react/linear/cloud-off'
import { CloudUploadIcon } from '@solar-icons/react/linear/cloud-upload'
import { LoaderIcon } from '@solar-icons/react/linear/loader'
import { useClinic } from '@/app/store/store'
import { formatTime } from '@/shared/lib/format'
import { Pill } from '@/shared/ui/patterns/fields'

/**
 * Honest cloud state in the topbar, beside the save status. A local save is
 * never shown as "synced": the label follows what the server actually
 * acknowledged, and the two attention states (conflict, failed) say which is
 * which. Hidden entirely while sync is off.
 */
export const SyncStatus = () => {
  const { session } = useClinic()
  if (!session.syncConfig) return null

  const status =
    session.syncStatus === 'conflict' ? (
      <Pill tone="bad" dot>
        <CloudCrossIcon size={12} aria-hidden />
        <Trans>Needs review</Trans>
      </Pill>
    ) : session.syncStatus === 'revoked' ? (
      <Pill tone="bad" dot>
        <CloudOffIcon size={12} aria-hidden />
        <Trans>Reconnect required</Trans>
      </Pill>
    ) : session.syncStatus === 'failed' ? (
      <Pill tone="bad" dot>
        <CloudCrossIcon size={12} aria-hidden />
        <Trans>Sync failed</Trans>
      </Pill>
    ) : session.syncStatus === 'offline' ? (
      <Pill tone="muted" dot>
        <CloudOffIcon size={12} aria-hidden />
        <Trans>Offline</Trans>
      </Pill>
    ) : session.syncStatus === 'syncing' ? (
      <Pill tone="muted" dot>
        <LoaderIcon size={12} className="animate-spin" aria-hidden />
        <Trans>Syncing…</Trans>
      </Pill>
    ) : session.syncStatus === 'pending' ? (
      <Pill tone="info" dot>
        <CloudUploadIcon size={12} aria-hidden />
        <Trans>Sync pending</Trans>
      </Pill>
    ) : session.syncedAt ? (
      <Pill tone="ok" dot>
        <CloudCheckIcon size={12} aria-hidden />
        <Trans>Synced {formatTime(session.syncedAt)}</Trans>
      </Pill>
    ) : null
  if (!status) return null
  return (
    <span role="status" aria-live="polite" aria-atomic="true">
      {status}
    </span>
  )
}
