import { addEventListener } from '@react-native-community/netinfo'
import type { ReachabilityPort } from '@groundwork/clinic-core'

/**
 * ReachabilityPort over NetInfo (spike/ADR-0042 "NetInfo-style"): the flag
 * is best-effort input to the sync engine's network outcome, never a
 * correctness dependency — foreground pull on open is the guarantee.
 */

let online = true

/** Starts watching connectivity; call once from the app root. */
export const startReachabilityWatch = (): (() => void) => {
  const unsubscribe = addEventListener((state) => {
    online = state.isConnected ?? true
  })
  return unsubscribe
}

export const netInfoReachability: ReachabilityPort = {
  isOnline: () => online,
}
