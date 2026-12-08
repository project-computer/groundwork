/**
 * One writer per browser. Two tabs of the web build each hold the whole
 * clinic document and save it whole, so without a lease the last tab to save
 * silently wins. The Web Locks API gives the first tab the lease; a second
 * tab waits (read-only) and takes over when the first closes. Browsers
 * without Web Locks keep today's behaviour: no lease, both tabs write.
 */

export interface TabLease {
  release: () => void
}

interface LockManagerLike {
  request: (
    name: string,
    options: { ifAvailable?: boolean },
    callback: (lock: unknown) => Promise<void>,
  ) => Promise<unknown>
}

export interface TabLeaseOptions {
  name?: string
  /** Resolve null instead of waiting when another tab holds the lease. */
  ifAvailable?: boolean
  /** Injectable for tests; defaults to `navigator.locks`. */
  locks?: LockManagerLike | null
}

const defaultLocks = (): LockManagerLike | null =>
  typeof navigator === 'undefined'
    ? null
    : ((navigator.locks as unknown as LockManagerLike | undefined) ?? null)

const TAB_LEASE_NAME = 'vetcare-single-writer'

const noop = () => {}

export const acquireTabLease = (options: TabLeaseOptions = {}): Promise<TabLease | null> => {
  const { name = TAB_LEASE_NAME, ifAvailable = false, locks = defaultLocks() } = options
  if (!locks) return Promise.resolve({ release: noop })

  return new Promise<TabLease | null>((resolve) => {
    let releaseLock: () => void = noop
    void locks.request(name, { ifAvailable }, (lock) => {
      if (lock === null) {
        resolve(null)
        return Promise.resolve()
      }
      resolve({ release: () => releaseLock() })
      // Holding the callback's promise holds the lock; releasing resolves it.
      return new Promise<void>((release) => {
        releaseLock = release
      })
    })
  })
}
