import { Trans } from '@lingui/react/macro'
import { CloudCheckIcon } from '@solar-icons/react/linear/cloud-check'
import { CloudCrossIcon } from '@solar-icons/react/linear/cloud-cross'
import { CloudOffIcon } from '@solar-icons/react/linear/cloud-off'
import { CloudUploadIcon } from '@solar-icons/react/linear/cloud-upload'
import { LoaderIcon } from '@solar-icons/react/linear/loader'
import type { SyncStatus } from '@clinic-core/sync/types'
import { formatTime } from '@/shared/lib/format'
import { syncStatusMeta, type SyncBadgeKind } from '@/shared/lib/sync-status'
import { Pill } from './fields'

const BadgeIcon = ({ kind }: { kind: SyncBadgeKind }) => {
  if (kind === 'needs-review' || kind === 'failed') return <CloudCrossIcon size={12} aria-hidden />
  if (kind === 'reconnect' || kind === 'offline') return <CloudOffIcon size={12} aria-hidden />
  if (kind === 'syncing') return <LoaderIcon size={12} className="animate-spin" aria-hidden />
  if (kind === 'pending') return <CloudUploadIcon size={12} aria-hidden />
  return <CloudCheckIcon size={12} aria-hidden />
}

/**
 * One rendering for both sync badges. The topbar adds the status landmark and
 * state icons; the settings panel keeps the plain pill and its own wording.
 */
export const SyncStatusPill = ({ status, surface, syncedAt }: { status: SyncStatus; surface: 'panel' | 'topbar'; syncedAt?: string }) => {
  const meta = syncStatusMeta(status, surface, syncedAt)
  if (!meta) return null
  const pill = (
    <Pill tone={meta.tone} dot>
      {surface === 'topbar' && <BadgeIcon kind={meta.kind} />}
      {meta.kind === 'needs-review' ? (
        <Trans>Needs review</Trans>
      ) : meta.kind === 'reconnect' ? (
        <Trans>Reconnect required</Trans>
      ) : meta.kind === 'failed' ? (
        <Trans>Sync failed</Trans>
      ) : meta.kind === 'offline' ? (
        <Trans>Offline</Trans>
      ) : meta.kind === 'syncing' ? (
        <Trans>Syncing…</Trans>
      ) : meta.kind === 'pending' ? (
        <Trans>Sync pending</Trans>
      ) : surface === 'topbar' && syncedAt ? (
        <Trans>Synced {formatTime(syncedAt)}</Trans>
      ) : (
        <Trans>Up to date</Trans>
      )}
    </Pill>
  )
  if (surface !== 'topbar') return pill
  return (
    <span role="status" aria-live="polite" aria-atomic="true">
      {pill}
    </span>
  )
}
