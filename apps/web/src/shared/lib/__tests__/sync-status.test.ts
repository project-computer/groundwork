import { describe, expect, it } from 'vitest'
import { syncStatusMeta } from '../sync-status'

describe('syncStatusMeta', () => {
  it('maps conflict, revoked and failed to the bad tone', () => {
    expect(syncStatusMeta('conflict', 'panel')).toEqual({ kind: 'needs-review', tone: 'bad' })
    expect(syncStatusMeta('revoked', 'topbar')).toEqual({ kind: 'reconnect', tone: 'bad' })
    expect(syncStatusMeta('failed', 'panel')).toEqual({ kind: 'failed', tone: 'bad' })
    expect(syncStatusMeta('failed', 'topbar')).toEqual({ kind: 'failed', tone: 'bad' })
  })

  it('keeps the panel and topbar offline states distinct', () => {
    expect(syncStatusMeta('offline', 'panel')).toEqual({ kind: 'failed', tone: 'bad' })
    expect(syncStatusMeta('offline', 'topbar')).toEqual({ kind: 'offline', tone: 'muted' })
  })

  it('maps in-flight and pending states', () => {
    expect(syncStatusMeta('syncing', 'panel')).toEqual({ kind: 'syncing', tone: 'muted' })
    expect(syncStatusMeta('pending', 'topbar')).toEqual({ kind: 'pending', tone: 'info' })
  })

  it('shows the panel as up to date, but the topbar only after a sync', () => {
    expect(syncStatusMeta('synced', 'panel')).toEqual({ kind: 'synced', tone: 'ok' })
    expect(syncStatusMeta('synced', 'topbar')).toBeNull()
    expect(syncStatusMeta('synced', 'topbar', '2026-12-08T10:00:00Z')).toEqual({ kind: 'synced', tone: 'ok' })
  })
})
