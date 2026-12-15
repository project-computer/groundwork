import NetInfo from '@react-native-community/netinfo'

/** Reachability for the sync engine's `online` flag (best-effort, like desktop). */
export const currentOnline = async (): Promise<boolean> => {
  try {
    const state = await NetInfo.fetch()
    return state.isConnected === true && state.isInternetReachable !== false
  } catch {
    return true
  }
}
