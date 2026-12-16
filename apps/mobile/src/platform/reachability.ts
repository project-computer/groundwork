import { addEventListener } from '@react-native-community/netinfo'
import type { ReachabilityPort } from '@groundwork/clinic-core'

let online = true

export const subscribeReachability = (listener: (online: boolean) => void): (() => void) =>
  addEventListener((state) => {
    online = state.isConnected ?? true
    listener(online)
  })

export const startReachabilityWatch = (): (() => void) => subscribeReachability(() => undefined)

export const netInfoReachability: ReachabilityPort = {
  isOnline: () => online,
}
