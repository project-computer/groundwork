/**
 * Platform detection (ADR-0034 Phase 1, ADR-0036): the same React app
 * runs three ways — browser PWA, Tauri desktop shell (restored under
 * ADR-0036), and native Android/iOS apps that do not use this UI. What
 * remains here is runtime detection plus the mobile-browser check the
 * theme uses to follow the system setting on phones.
 */

/** True inside the Tauri desktop shell (ADR-0036), false in a browser.
 * Tauri injects `__TAURI_INTERNALS__` into every app window it hosts. */
export const isTauriRuntime = (): boolean => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

/** Android/iOS browser user agents; a narrow desktop viewport is never
 * "mobile" for this check. */
const MOBILE_UA = /Android|iPhone|iPad|iPod/i

/** True on a phone/tablet browser, where the theme follows the system. */
export const isMobilePlatform = (): boolean => {
  if (typeof navigator === 'undefined') return false
  return MOBILE_UA.test(navigator.userAgent)
}
