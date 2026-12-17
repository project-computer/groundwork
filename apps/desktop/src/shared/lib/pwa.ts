const NETWORK_ONLY_PREFIXES = ['/api/', '/v1/'] as const
const NETWORK_ONLY_PATHS = ['/health'] as const

export const isNetworkOnlyPath = (pathname: string): boolean =>
  (NETWORK_ONLY_PATHS as readonly string[]).includes(pathname) ||
  NETWORK_ONLY_PREFIXES.some((prefix) => pathname.startsWith(prefix))

export const shellCacheName = (buildId: string): string => `vetcare-shell-${buildId}`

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
  onUpdateReady?: (apply: () => void) => void
  enabled?: boolean
}

export const registerServiceWorker = (options: RegisterServiceWorkerOptions = {}): (() => void) => {
  const { onUpdateReady, enabled = import.meta.env.PROD } = options
  if (!enabled || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return () => {}

  let disposed = false
  let reloadOnControllerChange = false
  const notify = (worker: ServiceWorker) => {
    if (disposed) return
    onUpdateReady?.(() => {
      reloadOnControllerChange = true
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
