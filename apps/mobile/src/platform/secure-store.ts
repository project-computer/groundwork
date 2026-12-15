import * as SecureStore from 'expo-secure-store'
import type { TokenStorePort } from '@groundwork/clinic-core'

/** TokenStorePort over Expo SecureStore (ADR-0044): device tokens and sync
 * config live in the OS keystore, never in SQLite or plaintext files. */
export const secureTokenStore: TokenStorePort = {
  getToken: async (key) => SecureStore.getItemAsync(key),
  setToken: async (key, value) => {
    await SecureStore.setItemAsync(key, value)
  },
  deleteToken: async (key) => {
    await SecureStore.deleteItemAsync(key)
  },
}
