import { addEventListener } from '@react-native-community/netinfo'
import type { ReachabilityPort } from '@groundwork/clinic-core'

/**
 * ReachabilityPort over NetInfo (spike/ADR-0042 "NetInfo-style"): the flag
 * is best-effort input to the sync engine's network outcome, never a
 * correctness dependency — foreground pull on open is the guarantee.
 */

let online = true

/** Subscribes to connectivity changes, keeping the `isOnline` flag fresh;
 * the sync cycle listens here for the reconnect pull (debounced there). */
export const subscribeReachability = (listener: (online: boolean) => void): (() => void) =>
  addEventListener((state) => {
    online = state.isConnected ?? true
    listener(online)
  })

/** Starts watching connectivity; call once from the app root. */
export const startReachabilityWatch = (): (() => void) => subscribeReachability(() => undefined)

export const netInfoReachability: ReachabilityPort = {
  isOnline: () => online,
}
