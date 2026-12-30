import { describe, expect, it, vi } from 'vitest'
import {
  buildServiceWorkerSource,
  isNetworkOnlyPath,
  requestPersistentStorage,
  shellCacheName,
} from '../pwa'

describe('isNetworkOnlyPath', () => {
  it('never caches API, sync or health responses', () => {
    expect(isNetworkOnlyPath('/api/notes')).toBe(true)
    expect(isNetworkOnlyPath('/v1/sync/push')).toBe(true)
    expect(isNetworkOnlyPath('/healthz')).toBe(true)
    expect(isNetworkOnlyPath('/readyz')).toBe(true)
    expect(isNetworkOnlyPath('/health')).toBe(false)
  })

  it('lets the app shell be cached', () => {
    expect(isNetworkOnlyPath('/')).toBe(false)
    expect(isNetworkOnlyPath('/index.html')).toBe(false)
    expect(isNetworkOnlyPath('/assets/index-abc123.js')).toBe(false)
  })
})

describe('buildServiceWorkerSource', () => {
  it('precaches every shell URL once, sorted, under the build cache', () => {
    const source = buildServiceWorkerSource('abc123', ['/index.html', '/assets/app.js', '/index.html'])
    const urls = /const SHELL_URLS = (.*)/.exec(source)?.[1]
    expect(JSON.parse(urls!)).toEqual(['/assets/app.js', '/index.html'])
    expect(source).toContain(`const SHELL_CACHE = ${JSON.stringify(shellCacheName('abc123'))}`)
  })

  it('is valid JavaScript', () => {
    expect(() => new Function(buildServiceWorkerSource('abc123', ['/']))).not.toThrow()
  })

  it('keeps the API paths network-only and falls back to the shell offline', () => {
    const source = buildServiceWorkerSource('abc123', ['/'])
    expect(source).toContain('"/api/"')
    expect(source).toContain('"/v1/"')
    expect(source).toContain('"/healthz"')
    expect(source).toContain('"/readyz"')
    expect(source).toContain("caches.match('/index.html')")
  })

  it('ignores Vary when matching assets (crossorigin requests carry an Origin header)', () => {
    expect(buildServiceWorkerSource('abc123', ['/'])).toContain('ignoreVary: true')
  })
})

describe('requestPersistentStorage', () => {
  it('asks once and reports the answer', async () => {
    const persist = vi.fn(async () => true)
    expect(await requestPersistentStorage({ persisted: async () => false, persist })).toBe(true)
    expect(persist).toHaveBeenCalledOnce()
  })

  it('does not ask again when storage is already persistent', async () => {
    const persist = vi.fn(async () => true)
    expect(await requestPersistentStorage({ persisted: async () => true, persist })).toBe(true)
    expect(persist).not.toHaveBeenCalled()
  })

  it('treats a refusal or an error as non-fatal', async () => {
    expect(await requestPersistentStorage({ persisted: async () => false, persist: async () => false })).toBe(false)
    expect(
      await requestPersistentStorage({
        persisted: async () => false,
        persist: async () => {
          throw new Error('denied')
        },
      }),
    ).toBe(false)
    expect(await requestPersistentStorage(undefined)).toBe(false)
  })
})
