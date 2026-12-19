import { afterEach, describe, expect, it, vi } from 'vitest'
import { applyTheme, getTheme, setTheme, themeIsLocked } from '../theme'

const mockColorScheme = (prefersDark: boolean) => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: prefersDark && query.includes('dark'),
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }))
}

afterEach(() => {
  window.localStorage.clear()
  document.documentElement.classList.remove('dark', 'light')
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('theme preferences', () => {
  it('persists and applies an explicit choice on the desktop', () => {
    setTheme('dark')
    expect(getTheme()).toBe('dark')
    expect(window.localStorage.getItem('clinicbook:theme')).toBe('dark')
    expect(document.documentElement.classList.contains('dark')).toBe(true)
  })

  it('follows the system choice when the OS prefers dark', () => {
    mockColorScheme(true)
    applyTheme('system')
    expect(document.documentElement.classList.contains('dark')).toBe(true)
  })
})

describe('mobile theme lock (issue 0004)', () => {
  it('reports the lock only inside the mobile shell', async () => {
    const platform = await import('@/shared/lib/platform')
    vi.spyOn(platform, 'isMobilePlatform').mockReturnValue(true)
    expect(themeIsLocked()).toBe(true)
  })

  it('ignores the stored choice and follows the system theme', async () => {
    const platform = await import('@/shared/lib/platform')
    vi.spyOn(platform, 'isMobilePlatform').mockReturnValue(true)
    mockColorScheme(true)
    window.localStorage.setItem('clinicbook:theme', 'light')

    expect(getTheme()).toBe('system')
    applyTheme()
    expect(document.documentElement.classList.contains('dark')).toBe(true)
    // setTheme must not overwrite the stored desktop preference.
    setTheme('light')
    expect(window.localStorage.getItem('clinicbook:theme')).toBe('light')
    expect(document.documentElement.classList.contains('dark')).toBe(true)
  })
})
