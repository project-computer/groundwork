import type { SyncStatus } from '@clinic-core/sync/types'

type SyncTone = 'ok' | 'info' | 'muted' | 'bad'
export type SyncBadgeKind = 'needs-review' | 'reconnect' | 'failed' | 'offline' | 'syncing' | 'pending' | 'synced'

interface SyncStatusMeta {
  kind: SyncBadgeKind
  tone: SyncTone
}

/**
 * The single status ladder behind every sync badge. The settings panel calls
 * offline devices "Sync failed" (a problem the clinic can act on); the topbar
 * says "Offline" and stays hidden until a device has synced at least once.
 */
export const syncStatusMeta = (status: SyncStatus, surface: 'panel' | 'topbar', syncedAt?: string): SyncStatusMeta | null => {
  switch (status) {
    case 'conflict':
      return { kind: 'needs-review', tone: 'bad' }
    case 'revoked':
      return { kind: 'reconnect', tone: 'bad' }
    case 'failed':
      return { kind: 'failed', tone: 'bad' }
    case 'offline':
      return surface === 'topbar' ? { kind: 'offline', tone: 'muted' } : { kind: 'failed', tone: 'bad' }
    case 'syncing':
      return { kind: 'syncing', tone: 'muted' }
    case 'pending':
      return { kind: 'pending', tone: 'info' }
    default:
      if (surface === 'topbar') return syncedAt ? { kind: 'synced', tone: 'ok' } : null
      return { kind: 'synced', tone: 'ok' }
  }
}
