import { afterEach, describe, expect, it, vi } from 'vitest'
import { isMobilePlatform } from '../platform'

/**
 * The mobile flag decides whether the theme follows the system (locked on
 * phones) or the in-app toggle. Pin the user-agent detection here.
 */

const setUserAgent = (userAgent: string) => {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(userAgent)
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('isMobilePlatform', () => {
  it('detects an Android browser', () => {
    setUserAgent('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36')
    expect(isMobilePlatform()).toBe(true)
  })

  it('detects an iPhone browser', () => {
    setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15')
    expect(isMobilePlatform()).toBe(true)
  })

  it('is false on a desktop browser', () => {
    setUserAgent('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15')
    expect(isMobilePlatform()).toBe(false)
  })
})
