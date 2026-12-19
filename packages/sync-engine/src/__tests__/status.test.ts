import { describe, expect, it } from 'vitest'
import { resolveSaveStatus } from '../status'

const base = {
  localWritePending: false,
  inFlight: false,
  pendingMutations: 0,
  conflicts: 0,
  lastError: null as string | null,
}

describe('resolveSaveStatus', () => {
  it('says saving while the local write is in progress', () => {
    expect(resolveSaveStatus({ ...base, localWritePending: true })).toEqual({
      status: 'saving',
      badge: null,
    })
  })

  it('says saved on device while the outbox still has work', () => {
    expect(resolveSaveStatus({ ...base, pendingMutations: 2 })).toEqual({
      status: 'saved_on_device',
      badge: 'waiting_to_sync',
    })
  })

  it('only says synced when nothing is pending', () => {
    expect(resolveSaveStatus(base)).toEqual({ status: 'synced', badge: null })
  })

  it('surfaces conflicts above everything else', () => {
    expect(
      resolveSaveStatus({ ...base, conflicts: 1, pendingMutations: 3 }),
    ).toEqual({ status: 'conflict', badge: null })
  })

  it('shows an error when the last attempt failed and nothing is in flight', () => {
    expect(
      resolveSaveStatus({
        ...base,
        pendingMutations: 1,
        lastError: 'offline',
      }),
    ).toEqual({ status: 'error', badge: 'waiting_to_sync' })
  })

  it('hides the error while a retry is in flight', () => {
    expect(
      resolveSaveStatus({
        ...base,
        pendingMutations: 1,
        inFlight: true,
        lastError: 'offline',
      }),
    ).toEqual({ status: 'saved_on_device', badge: 'waiting_to_sync' })
  })
})
