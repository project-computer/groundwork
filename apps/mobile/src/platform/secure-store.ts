import * as SecureStore from 'expo-secure-store'
import type { TokenStorePort } from '@groundwork/clinic-core'

export const secureTokenStore: TokenStorePort = {
  getToken: async (key) => SecureStore.getItemAsync(key),
  setToken: async (key, value) => {
    await SecureStore.setItemAsync(key, value)
  },
  deleteToken: async (key) => {
    await SecureStore.deleteItemAsync(key)
  },
}
