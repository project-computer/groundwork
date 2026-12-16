import { AppState } from 'react-native'
import type { AppLifecyclePort } from '../store/mobile-store'

export const rnAppLifecycle: AppLifecyclePort = {
  onBackground: (handler) => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'background' || state === 'inactive') handler()
    })
    return () => subscription.remove()
  },
}

export const subscribeAppState = (listener: (active: boolean) => void): (() => void) => {
  const subscription = AppState.addEventListener('change', (state) => listener(state === 'active'))
  return () => subscription.remove()
}
