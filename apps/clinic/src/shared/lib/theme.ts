import { isMobilePlatform } from '@/shared/lib/platform'

export type ThemeChoice = 'light' | 'dark' | 'system'

export const THEME_CHOICES: ThemeChoice[] = ['light', 'dark', 'system']

const THEME_KEY = 'clinicbook:theme'

/**
 * Android paints the status-bar icons to match the system theme, not the
 * WebView. Forcing "system" on mobile keeps the app and the status bar in
 * agreement without a native bridge (issue 0004); the toggle is hidden there.
 */
export const themeIsLocked = (): boolean => isMobilePlatform()

const systemPrefersDark = (): boolean => {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches
}

export const getTheme = (): ThemeChoice => {
  if (themeIsLocked()) return 'system'
  try {
    const stored = window.localStorage.getItem(THEME_KEY)
    if (stored === 'light' || stored === 'dark' || stored === 'system') return stored
  } catch {
    // localStorage unavailable — fall through to system default.
  }
  return 'system'
}

const resolvedTheme = (choice: ThemeChoice = getTheme()): 'light' | 'dark' => {
  return choice === 'dark' || (choice === 'system' && systemPrefersDark()) ? 'dark' : 'light'
}

/** Reflects the resolved theme on <html> as a `dark`/`light` class. */
export const applyTheme = (choice: ThemeChoice = getTheme()) => {
  const effective = themeIsLocked() ? 'system' : choice
  const dark = resolvedTheme(effective) === 'dark'
  document.documentElement.classList.toggle('dark', dark)
  document.documentElement.classList.toggle('light', !dark)
}

export const setTheme = (choice: ThemeChoice) => {
  // The mobile shell follows the system theme so native chrome and the
  // WebView cannot disagree; ignore any stale stored choice from a previous
  // desktop profile.
  if (themeIsLocked()) return
  try {
    window.localStorage.setItem(THEME_KEY, choice)
  } catch {
    // Choice stays session-only when persistence is unavailable.
  }
  applyTheme(choice)
}

/** Re-applies the theme when the OS preference changes while on "system". */
const onSystemThemeChange = () => applyTheme()

export const watchSystemTheme = (): () => void => {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {}
  const query = window.matchMedia('(prefers-color-scheme: dark)')
  query.addEventListener('change', onSystemThemeChange)
  return () => query.removeEventListener('change', onSystemThemeChange)
}
