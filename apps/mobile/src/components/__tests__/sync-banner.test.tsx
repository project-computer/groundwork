import { render } from '@testing-library/react-native'
import { SyncBanner } from '../sync-banner'

describe('SyncBanner (R3 states)', () => {
  it('is hidden only while sync is off', async () => {
    const screen = await render(<SyncBanner status="disabled" dirty={false} />)
    expect(screen.queryByText('Sync is off')).toBeNull()
  })

  it('shows syncing', async () => {
    const screen = await render(<SyncBanner status="syncing" dirty={false} />)
    expect(screen.getByText('Syncing…')).toBeTruthy()
  })

  it('shows synced with the time it settled', async () => {
    const screen = await render(<SyncBanner status="synced" dirty={false} syncedAt="2026-01-02T03:04:05.000Z" />)
    expect(screen.getByText(/Synced \d{2}:\d{2}/)).toBeTruthy()
  })

  it('shows synced without a time when none is known yet', async () => {
    const screen = await render(<SyncBanner status="synced" dirty={false} />)
    expect(screen.getByText('Synced')).toBeTruthy()
  })

  it('shows waiting (not synced) when the last sync is behind local changes', async () => {
    const screen = await render(<SyncBanner status="synced" dirty syncedAt="2026-01-02T03:04:05.000Z" />)
    expect(screen.getByText('Waiting to sync')).toBeTruthy()
  })

  it('shows pending', async () => {
    const screen = await render(<SyncBanner status="pending" dirty={false} />)
    expect(screen.getByText('Waiting to sync')).toBeTruthy()
  })

  it('shows offline', async () => {
    const screen = await render(<SyncBanner status="offline" dirty={false} />)
    expect(screen.getByText('Offline — changes stay on this device')).toBeTruthy()
  })

  it('shows failed', async () => {
    const screen = await render(<SyncBanner status="failed" dirty={false} />)
    expect(screen.getByText('Sync failed — try again')).toBeTruthy()
  })

  it('shows conflict (signal only)', async () => {
    const screen = await render(<SyncBanner status="conflict" dirty />)
    expect(screen.getByText('Sync conflict — review needed')).toBeTruthy()
  })

  it('shows revoked', async () => {
    const screen = await render(<SyncBanner status="revoked" dirty={false} />)
    expect(screen.getByText('This device was revoked')).toBeTruthy()
  })
})
