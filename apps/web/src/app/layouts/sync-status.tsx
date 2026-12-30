import { useClinic } from '@/app/store/store'
import { SyncStatusPill } from '@/shared/ui/patterns/sync-status-pill'

/**
 * Honest cloud state in the topbar, beside the save status. A local save is
 * never shown as "synced": the label follows what the server actually
 * acknowledged, and the two attention states (conflict, failed) say which is
 * which. Hidden entirely while sync is off.
 */
export const SyncStatus = () => {
  const { session } = useClinic()
  if (!session.syncConfig) return null
  return <SyncStatusPill status={session.syncStatus} surface="topbar" syncedAt={session.syncedAt} />
}
