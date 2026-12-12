/**
 * Web-platform detection (ADR-0034 Phase 1): the web app is browser-only
 * now — the Tauri shell is gone, and each native platform has its own app
 * under `platforms/`. What remains is the mobile-browser check the theme
 * uses to follow the system setting on phones.
 */

/** Android/iOS browser user agents; a narrow desktop viewport is never
 * "mobile" for this check. */
const MOBILE_UA = /Android|iPhone|iPad|iPod/i

/** True on a phone/tablet browser, where the theme follows the system. */
export const isMobilePlatform = (): boolean => {
  if (typeof navigator === 'undefined') return false
  return MOBILE_UA.test(navigator.userAgent)
}
