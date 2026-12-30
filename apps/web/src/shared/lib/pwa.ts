/**
 * The web shell's PWA layer: the service-worker source is generated at build
 * time from this module, and the browser registers it. Kept transport-free
 * and side-effect-free at module level so the Vite config can import it and
 * the build's service worker can be unit-tested as plain text.
 */

/** API paths are never served from the cache: their data is not static. */
const NETWORK_ONLY_PREFIXES = ['/api/', '/v1/'] as const
const NETWORK_ONLY_PATHS = ['/healthz', '/readyz'] as const

export const isNetworkOnlyPath = (pathname: string): boolean =>
  (NETWORK_ONLY_PATHS as readonly string[]).includes(pathname) ||
  NETWORK_ONLY_PREFIXES.some((prefix) => pathname.startsWith(prefix))

export const shellCacheName = (buildId: string): string => `vetcare-shell-${buildId}`

/**
 * The whole shell is small (one app chunk, one stylesheet, the fonts and the
 * locale catalogs), so install precaches all of it and the app opens offline.
 * Navigations stay network-first so a deployed update is picked up; assets are
 * cache-first because their names are content-hashed.
 */
export const buildServiceWorkerSource = (buildId: string, shellUrls: readonly string[]): string => {
  const urls = [...new Set(shellUrls)].toSorted()
  const lines = [
    `const SHELL_CACHE = ${JSON.stringify(shellCacheName(buildId))}`,
    `const SHELL_URLS = ${JSON.stringify(urls)}`,
    `const NETWORK_ONLY_PREFIXES = ${JSON.stringify(NETWORK_ONLY_PREFIXES)}`,
    `const NETWORK_ONLY_PATHS = ${JSON.stringify(NETWORK_ONLY_PATHS)}`,
    `const isNetworkOnly = (pathname) =>
  NETWORK_ONLY_PATHS.includes(pathname) ||
  NETWORK_ONLY_PREFIXES.some((prefix) => pathname.startsWith(prefix))`,
    `self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL_CACHE).then((cache) => cache.addAll(SHELL_URLS)))
})`,
    `self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys()
    await Promise.all(
      keys
        .filter((key) => key.startsWith('vetcare-shell-') && key !== SHELL_CACHE)
        .map((key) => caches.delete(key)),
    )
    await self.clients.claim()
  })())
})`,
    `self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting()
})`,
    `self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin || isNetworkOnly(url.pathname)) return
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(async () => (await caches.match('/index.html')) || Response.error()),
    )
    return
  }
  event.respondWith(
    (async () =>
      (await caches.match(request, { ignoreSearch: true, ignoreVary: true })) || fetch(request))(),
  )
})`,
  ]
  return `${lines.join('\n\n')}\n`
}

/**
 * Asks the browser to keep this origin's storage instead of evicting it under
 * pressure (ADR-0003). A refusal is not an error: the app keeps working, the
 * data is just evictable.
 */
export const requestPersistentStorage = async (
  storage: Pick<StorageManager, 'persisted' | 'persist'> | undefined =
    typeof navigator === 'undefined' ? undefined : navigator.storage,
): Promise<boolean> => {
  if (!storage) return false
  try {
    if (await storage.persisted()) return true
    return await storage.persist()
  } catch {
    return false
  }
}

export interface RegisterServiceWorkerOptions {
  /** Called when an installed update is waiting for the user to accept it. */
  onUpdateReady?: (apply: () => void) => void
  /** Tests and non-browser builds turn registration off. */
  enabled?: boolean
}

/**
 * Registers the generated service worker in production builds. Returns its
 * cleanup. The update is only applied on request: `apply` tells the waiting
 * worker to take over, and the page reloads once it does.
 */
export const registerServiceWorker = (options: RegisterServiceWorkerOptions = {}): (() => void) => {
  const { onUpdateReady, enabled = import.meta.env.PROD } = options
  if (!enabled || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return () => {}

  let disposed = false
  let reloadOnControllerChange = false
  const notify = (worker: ServiceWorker) => {
    if (disposed) return
    onUpdateReady?.(() => {
      reloadOnControllerChange = true
      // A ServiceWorker's postMessage takes no targetOrigin — that rule is
      // for window.postMessage.
      // oxlint-disable-next-line unicorn/require-post-message-target-origin
      worker.postMessage({ type: 'SKIP_WAITING' })
    })
  }
  const onControllerChange = () => {
    if (reloadOnControllerChange) window.location.reload()
  }

  navigator.serviceWorker.addEventListener('controllerchange', onControllerChange)
  void navigator.serviceWorker
    .register('/sw.js', { scope: '/', updateViaCache: 'none' })
    .then((registration) => {
      if (disposed) return
      if (registration.waiting && navigator.serviceWorker.controller) notify(registration.waiting)
      registration.addEventListener('updatefound', () => {
        const worker = registration.installing
        if (!worker) return
        worker.addEventListener('statechange', () => {
          if (worker.state === 'installed' && navigator.serviceWorker.controller) notify(worker)
        })
      })
    })
    .catch(() => {})

  return () => {
    disposed = true
    navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange)
  }
}
