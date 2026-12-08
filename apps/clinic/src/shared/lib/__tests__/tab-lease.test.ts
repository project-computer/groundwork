import { describe, expect, it } from 'vitest'
import { acquireTabLease } from '../tab-lease'

interface FakeLocks {
  request: (
    name: string,
    options: { ifAvailable?: boolean },
    callback: (lock: unknown) => Promise<void>,
  ) => Promise<void>
}

/** The Web Locks API, reduced to what the lease uses: one lock, a queue. */
const createFakeLocks = (): FakeLocks => {
  let held = false
  const waiting: Array<() => void> = []
  const request = (
    _name: string,
    options: { ifAvailable?: boolean },
    callback: (lock: unknown) => Promise<void>,
  ): Promise<void> =>
    new Promise<void>((resolve) => {
      const grant = () => {
        held = true
        void callback({}).then(() => {
          held = false
          resolve()
          waiting.shift()?.()
        })
      }
      if (!held) {
        grant()
        return
      }
      if (options.ifAvailable) {
        void callback(null).then(resolve)
        return
      }
      waiting.push(grant)
    })
  return { request }
}

describe('acquireTabLease', () => {
  it('grants the first tab and hands the lease to the queued tab when it closes', async () => {
    const locks = createFakeLocks()
    const first = await acquireTabLease({ locks })
    expect(first).not.toBeNull()

    let secondAcquired = false
    const secondPromise = acquireTabLease({ locks }).then((lease) => {
      secondAcquired = lease !== null
      return lease
    })
    await Promise.resolve()
    expect(secondAcquired).toBe(false)

    first!.release()
    const second = await secondPromise
    expect(secondAcquired).toBe(true)
    second!.release()
  })

  it('answers null at once when another tab writes and ifAvailable is set', async () => {
    const locks = createFakeLocks()
    const first = await acquireTabLease({ locks })
    expect(await acquireTabLease({ locks, ifAvailable: true })).toBeNull()
    first!.release()
  })

  it('keeps working where Web Locks do not exist', async () => {
    const lease = await acquireTabLease({ locks: null })
    expect(lease).not.toBeNull()
    lease!.release()
  })
})
