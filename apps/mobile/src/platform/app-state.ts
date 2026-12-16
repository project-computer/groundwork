import { AppState } from 'react-native'
import type { AppLifecyclePort } from '../store/mobile-store'

/**
 * AppLifecyclePort over React Native AppState: the store flushes pending
 * saves when the app leaves the foreground (background or inactive), so a
 * process kill after backgrounding still finds the debounced edit on disk.
 */
export const rnAppLifecycle: AppLifecyclePort = {
  onBackground: (handler) => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'background' || state === 'inactive') handler()
    })
    return () => subscription.remove()
  },
}

/**
 * AppState adapter for the sync cycle (ADR-0044): the store hears only
 * "active or not", never the native module. Foreground (`active`) is the
 * pull guarantee; background/inactive merely stops the poll.
 */
export const subscribeAppState = (listener: (active: boolean) => void): (() => void) => {
  const subscription = AppState.addEventListener('change', (state) => listener(state === 'active'))
  return () => subscription.remove()
}
