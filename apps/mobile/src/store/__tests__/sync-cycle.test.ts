import { createSyncCycle, nextPollDelayMs } from '../sync-cycle'

/** Fake event-source harness: `runSync` stands in for the store's pull,
 * `online`/`enabled` are the flags the real wiring reads. */
const setup = (initialOnline = true) => {
  let online = initialOnline
  let enabled = true
  const runSync = jest.fn(async () => true)
  const cycle = createSyncCycle({
    runSync,
    isOnline: () => online,
    isEnabled: () => enabled,
    pollMs: 60_000,
    reconnectDebounceMs: 500,
  })
  return {
    cycle,
    runSync,
    setOnline: (next: boolean): void => {
      online = next
    },
    setEnabled: (next: boolean): void => {
      enabled = next
    },
  }
}

const flush = async (): Promise<void> => {
  await Promise.resolve()
  await Promise.resolve()
}

describe('sync cycle triggers (R3)', () => {
  beforeEach(() => {
    jest.useFakeTimers()
  })

  afterEach(() => {
    jest.useRealTimers()
  })

  it('foreground (active) triggers an immediate sync', async () => {
    const { cycle, runSync } = setup()
    cycle.notifyForeground()
    expect(runSync).toHaveBeenCalledTimes(1)
    await flush()
    cycle.dispose()
  })

  it('background stops the poll; foregrounding again resumes and pulls', async () => {
    const { cycle, runSync } = setup()
    cycle.refresh()
    cycle.notifyBackground()
    jest.advanceTimersByTime(120_000)
    await flush()
    expect(runSync).not.toHaveBeenCalled()
    cycle.notifyForeground()
    expect(runSync).toHaveBeenCalledTimes(1)
    await flush()
    cycle.dispose()
  })

  it('reconnect is debounced: a burst of online events settles into one sync', async () => {
    const { cycle, runSync, setOnline } = setup(false)
    setOnline(true)
    cycle.notifyOnline()
    jest.advanceTimersByTime(200)
    cycle.notifyOnline()
    jest.advanceTimersByTime(200)
    cycle.notifyOnline()
    jest.advanceTimersByTime(499)
    expect(runSync).not.toHaveBeenCalled()
    jest.advanceTimersByTime(1)
    expect(runSync).toHaveBeenCalledTimes(1)
    await flush()
    cycle.dispose()
  })

  it('makes no sync attempts while offline (poll, foreground and debounced reconnect)', async () => {
    const { cycle, runSync, setOnline } = setup(true)
    cycle.refresh()
    setOnline(false)
    cycle.notifyOffline()
    jest.advanceTimersByTime(600_000)
    await flush()
    cycle.notifyForeground()
    jest.advanceTimersByTime(600_000)
    await flush()
    expect(runSync).not.toHaveBeenCalled()
    cycle.dispose()
  })

  it('polls every 60 s while active and online', async () => {
    const { cycle, runSync } = setup()
    cycle.refresh()
    jest.advanceTimersByTime(59_999)
    expect(runSync).not.toHaveBeenCalled()
    jest.advanceTimersByTime(1)
    expect(runSync).toHaveBeenCalledTimes(1)
    await flush()
    jest.advanceTimersByTime(60_000)
    expect(runSync).toHaveBeenCalledTimes(2)
    await flush()
    cycle.dispose()
  })

  it('backs off exponentially after failures and resets on success', async () => {
    const { cycle, runSync } = setup()
    runSync.mockResolvedValue(false)
    cycle.refresh()
    jest.advanceTimersByTime(60_000)
    await flush()
    expect(runSync).toHaveBeenCalledTimes(1)
    // After one failure the next poll is 120 s out, not 60 s.
    jest.advanceTimersByTime(60_000)
    await flush()
    expect(runSync).toHaveBeenCalledTimes(1)
    jest.advanceTimersByTime(60_000)
    await flush()
    expect(runSync).toHaveBeenCalledTimes(2)
    // Success resets the backoff to the plain 60 s poll.
    runSync.mockResolvedValue(true)
    jest.advanceTimersByTime(240_000)
    await flush()
    expect(runSync).toHaveBeenCalledTimes(3)
    jest.advanceTimersByTime(60_000)
    expect(runSync).toHaveBeenCalledTimes(4)
    await flush()
    cycle.dispose()
  })

  it('nextPollDelayMs grows 60s → 120s → 240s and caps at 300s', () => {
    expect(nextPollDelayMs(0)).toBe(60_000)
    expect(nextPollDelayMs(1)).toBe(120_000)
    expect(nextPollDelayMs(2)).toBe(240_000)
    expect(nextPollDelayMs(3)).toBe(300_000)
    expect(nextPollDelayMs(9)).toBe(300_000)
  })

  it('coalesces triggers that land mid-cycle into exactly one re-run', async () => {
    const { cycle } = setup()
    const gate: { release: (() => void) | null } = { release: null }
    const runSync = jest.fn(
      () =>
        new Promise<boolean>((resolve) => {
          gate.release = () => resolve(true)
        }),
    )
    const coalescing = createSyncCycle({ runSync, isOnline: () => true, isEnabled: () => true })
    void coalescing.requestSync()
    expect(runSync).toHaveBeenCalledTimes(1)
    void coalescing.requestSync()
    coalescing.notifyForeground()
    gate.release?.()
    await flush()
    // The pending re-run is the second call — not one per trigger.
    expect(runSync).toHaveBeenCalledTimes(2)
    gate.release?.()
    await flush()
    expect(runSync).toHaveBeenCalledTimes(2)
    cycle.dispose()
    coalescing.dispose()
  })

  it('does not sync while disabled, and poll scheduling follows enablement', async () => {
    const { cycle, runSync, setEnabled } = setup()
    setEnabled(false)
    cycle.notifyForeground()
    cycle.refresh()
    jest.advanceTimersByTime(120_000)
    await flush()
    expect(runSync).not.toHaveBeenCalled()
    setEnabled(true)
    cycle.refresh()
    jest.advanceTimersByTime(60_000)
    expect(runSync).toHaveBeenCalledTimes(1)
    await flush()
    cycle.dispose()
  })

  it('a manual request while offline still runs once (store settles the banner offline, no network)', async () => {
    const { cycle, runSync } = setup(false)
    await cycle.requestSync()
    expect(runSync).toHaveBeenCalledTimes(1)
    cycle.dispose()
  })
})
