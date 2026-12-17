export const isTauriRuntime = (): boolean => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

const MOBILE_UA = /Android|iPhone|iPad|iPod/i

export const isMobilePlatform = (): boolean => {
  if (typeof navigator === 'undefined') return false
  return MOBILE_UA.test(navigator.userAgent)
}
