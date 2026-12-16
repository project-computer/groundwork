/**
 * Sync-cycle triggers (R3, ADR-0044): correctness never depends on
 * background execution. The guarantee is a pull when the app opens/returns
 * to the foreground, one when connectivity returns (debounced), one on
 * demand (pull-to-refresh / Sync now), and a 60 s poll while active and
 * online (desktop parity) with exponential backoff so a dead server is not
 * hammered. Polling stops offline or backgrounded; a trigger that lands
 * mid-cycle coalesces into exactly one re-run.
 *
 * This module is pure orchestration over injected ports — the AppState /
 * NetInfo event sources are faked in tests (see `SyncTriggerSources`) and
 * the actual sync work belongs to the caller (`runSync` returns whether
 * the cycle settled synced; the store's wrapper also refuses to touch the
 * network while offline or revoked).
 */

export type SyncTrigger = 'foreground' | 'online' | 'poll' | 'manual'

/** Event sources the store subscribes to; platform adapters wrap the
 * native modules (ADR-0044), tests substitute fakes. */
export interface SyncTriggerSources {
  subscribeForeground: (listener: (active: boolean) => void) => () => void
  subscribeOnline: (listener: (online: boolean) => void) => () => void
}

export interface SyncCycleDeps {
  /** Runs one sync cycle; resolves true when it settled synced. */
  runSync: () => Promise<boolean>
  isOnline: () => boolean
  /** False while sync is off or this device has been revoked. */
  isEnabled: () => boolean
  pollMs?: number
  maxPollMs?: number
  reconnectDebounceMs?: number
}

export interface SyncCycle {
  notifyForeground: () => void
  notifyBackground: () => void
  notifyOnline: () => void
  notifyOffline: () => void
  /** On-demand sync (pull-to-refresh, Sync now, boot/enroll pull). */
  requestSync: () => Promise<void>
  /** Re-evaluate scheduling after enrollment/hydration/status changes. */
  refresh: () => void
  dispose: () => void
}

/** Desktop parity (`SYNC_POLL_MS` in the web store). */
export const SYNC_POLL_MS = 60_000
export const SYNC_MAX_POLL_MS = 300_000
export const RECONNECT_DEBOUNCE_MS = 500

/** Poll delay after `failures` consecutive failed cycles: 60 s, 120 s,
 * 240 s, then capped at 5 minutes. */
export const nextPollDelayMs = (
  failures: number,
  pollMs: number = SYNC_POLL_MS,
  maxPollMs: number = SYNC_MAX_POLL_MS,
): number =>
  Math.min(pollMs * 2 ** Math.min(Math.max(failures, 0), 10), maxPollMs)

export const createSyncCycle = (deps: SyncCycleDeps): SyncCycle => {
  const pollMs = deps.pollMs ?? SYNC_POLL_MS
  const maxPollMs = deps.maxPollMs ?? SYNC_MAX_POLL_MS
  const debounceMs = deps.reconnectDebounceMs ?? RECONNECT_DEBOUNCE_MS

  let disposed = false
  let active = true
  let online = deps.isOnline()
  let running = false
  let runningPromise: Promise<void> | null = null
  let pendingRerun = false
  let failures = 0
  let pollTimer: ReturnType<typeof setTimeout> | null = null
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null

  const clearPoll = (): void => {
    if (pollTimer) {
      clearTimeout(pollTimer)
      pollTimer = null
    }
  }

  const clearReconnectDebounce = (): void => {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer)
      reconnectTimer = null
    }
  }

  const schedulePoll = (): void => {
    if (
      disposed ||
      running ||
      pollTimer ||
      !active ||
      !online ||
      !deps.isOnline() ||
      !deps.isEnabled()
    ) {
      return
    }
    pollTimer = setTimeout(() => {
      pollTimer = null
      void execute('poll')
    }, nextPollDelayMs(failures, pollMs, maxPollMs))
  }

  const execute = (trigger: SyncTrigger): Promise<void> => {
    if (disposed) return Promise.resolve()
    if (running) {
      // Coalesce: a trigger mid-cycle re-runs exactly once when it settles.
      pendingRerun = true
      return runningPromise ?? Promise.resolve()
    }
    if (!deps.isEnabled()) return Promise.resolve()
    // Foreground/online/poll triggers never start a cycle while offline;
    // an explicit manual request still runs so the store can settle the
    // banner on `offline` (without touching the network).
    if (trigger !== 'manual' && (!online || !deps.isOnline())) {
      return Promise.resolve()
    }
    clearPoll()
    clearReconnectDebounce()
    running = true
    const run = async (): Promise<void> => {
      try {
        const settled = await deps.runSync()
        failures = settled ? 0 : failures + 1
      } catch {
        failures += 1
      } finally {
        running = false
        runningPromise = null
        const rerun = pendingRerun
        pendingRerun = false
        if (
          rerun &&
          !disposed &&
          active &&
          online &&
          deps.isOnline() &&
          deps.isEnabled()
        ) {
          void execute('foreground')
        } else {
          schedulePoll()
        }
      }
    }
    runningPromise = run()
    return runningPromise
  }

  return {
    notifyForeground: () => {
      if (disposed) return
      active = true
      online = deps.isOnline()
      if (!deps.isEnabled() || !online) return
      void execute('foreground')
    },
    notifyBackground: () => {
      active = false
      pendingRerun = false
      clearPoll()
      clearReconnectDebounce()
    },
    notifyOnline: () => {
      if (disposed) return
      online = true
      clearPoll()
      // Debounced: connectivity flapping must not storm the server, and a
      // burst of reconnect events settles into the one guaranteed pull.
      clearReconnectDebounce()
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null
        if (active && deps.isEnabled() && deps.isOnline()) void execute('online')
      }, debounceMs)
    },
    notifyOffline: () => {
      online = false
      pendingRerun = false
      clearPoll()
      clearReconnectDebounce()
    },
    requestSync: () => execute('manual'),
    refresh: () => {
      if (disposed) return
      online = deps.isOnline()
      if (!deps.isEnabled() || !active || !online) {
        clearPoll()
        return
      }
      schedulePoll()
    },
    dispose: () => {
      disposed = true
      pendingRerun = false
      clearPoll()
      clearReconnectDebounce()
    },
  }
}
