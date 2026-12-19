export type SaveStatus =
  | 'saving'
  | 'saved_on_device'
  | 'synced'
  | 'conflict'
  | 'error'

export type SaveBadge = 'waiting_to_sync' | null

export type SaveStatusInput = {
  /** A debounced edit is being written to local storage right now. */
  localWritePending: boolean
  /** The outbox worker is talking to the server right now. */
  inFlight: boolean
  pendingMutations: number
  conflicts: number
  lastError: string | null
}

export type SaveStatusResult = {
  status: SaveStatus
  badge: SaveBadge
}

/**
 * The truthful save-state machine: the pill only says "synced" after the
 * server acknowledged every pending mutation.
 */
export const resolveSaveStatus = ({
  localWritePending,
  inFlight,
  pendingMutations,
  conflicts,
  lastError,
}: SaveStatusInput): SaveStatusResult => {
  if (localWritePending) return { status: 'saving', badge: null }
  if (conflicts > 0) return { status: 'conflict', badge: null }
  if (pendingMutations > 0) {
    if (lastError !== null && !inFlight) {
      return { status: 'error', badge: 'waiting_to_sync' }
    }
    return { status: 'saved_on_device', badge: 'waiting_to_sync' }
  }
  return { status: 'synced', badge: null }
}
