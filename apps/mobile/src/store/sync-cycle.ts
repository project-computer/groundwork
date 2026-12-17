export type SyncTrigger = 'foreground' | 'online' | 'poll' | 'manual'

export interface SyncTriggerSources {
  subscribeForeground: (listener: (active: boolean) => void) => () => void
  subscribeOnline: (listener: (online: boolean) => void) => () => void
}

export interface SyncCycleDeps {
  runSync: () => Promise<boolean>
  isOnline: () => boolean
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
  requestSync: () => Promise<void>
  refresh: () => void
  dispose: () => void
}

export const SYNC_POLL_MS = 60_000
export const SYNC_MAX_POLL_MS = 300_000
export const RECONNECT_DEBOUNCE_MS = 500

const MAX_BACKOFF_DOUBLINGS = 10

export const nextPollDelayMs = (
  failures: number,
  pollMs: number = SYNC_POLL_MS,
  maxPollMs: number = SYNC_MAX_POLL_MS,
): number =>
  Math.min(pollMs * 2 ** Math.min(Math.max(failures, 0), MAX_BACKOFF_DOUBLINGS), maxPollMs)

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
      pendingRerun = true
      return runningPromise ?? Promise.resolve()
    }
    if (!deps.isEnabled()) return Promise.resolve()
    if (trigger !== 'manual' && (!online || !deps.isOnline())) {
      return Promise.resolve()
    }
    clearPoll()
    clearReconnectDebounce()
    running = true
    const run = async (): Promise<void> => {
      try {
        const succeeded = await deps.runSync()
        failures = succeeded ? 0 : failures + 1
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
