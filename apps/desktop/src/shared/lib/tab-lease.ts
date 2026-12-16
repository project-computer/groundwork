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
  ifAvailable?: boolean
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
      return new Promise<void>((release) => {
        releaseLock = release
      })
    })
  })
}
