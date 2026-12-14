import '@/shared/styles/index.css'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, render } from 'vitest-browser-react'
import { page } from 'vitest/browser'
import { App } from '@/app/App'
import { createEmptyClinicState } from '@/shared/domain/types'

const STORAGE_KEY = 'vetcare:state:v1'
const CONFIG_KEY = 'vetcare:sync:config:v1'
const META_KEY = 'vetcare:sync:meta:v1'

/** A clinic whose sync connection still uses the administrator token. */
const seed = () => {
  const state = createEmptyClinicState()
  state.clinic = { ...state.clinic, id: 'c-1', name: 'Sync Clinic', setupComplete: true }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  localStorage.setItem(CONFIG_KEY, JSON.stringify({ url: 'https://sync.test', token: 'admin-token', deviceName: 'Front desk', clinicId: 'c-1' }))
  localStorage.setItem(META_KEY, JSON.stringify({ deviceId: 'dev-1', serverVersion: 0, dirty: false }))
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

/** The sync server, as seen from the wire: only `fetch` is stubbed. */
const syncServer = () => {
  const calls: string[] = []
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    calls.push(`${method} ${url}`)
    if (method === 'POST' && url.endsWith('/v1/sync/devices')) {
      return json(200, { deviceId: 'dev-1', name: 'Front desk', token: 'vt_device' })
    }
    if (method === 'GET' && url.includes('/v1/sync/devices?clinicId=')) {
      return json(200, {
        devices: [{ deviceId: 'dev-1', name: 'Front desk', registeredAt: '2026-12-08T00:00:00Z', lastSeenAt: '2026-12-08T00:00:00Z', revoked: false }],
      })
    }
    if (method === 'POST' && url.endsWith('/v1/sync/push')) return json(200, { version: 1, duplicate: false })
    if (method === 'GET' && url.includes('/v1/sync/pull')) return json(200, { clinicId: 'c-1', version: 1, document: null, updatedAt: null })
    return json(404, { error: 'not_found' })
  })
  vi.stubGlobal('fetch', fetchMock)
  return calls
}

const openSettings = async () => {
  await page.viewport(1280, 900)
  seed()
  await render(<App />)
  await new Promise((resolve) => setTimeout(resolve, 50))
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await new Promise((resolve) => setTimeout(resolve, 50))
}

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.unstubAllGlobals()
})

it('registers this device and replaces the administrator token with its own', async () => {
  const calls = syncServer()
  await openSettings()

  await page.getByTestId('sync-register-device').click()

  // The connection now holds the device token the server returned…
  await expect.poll(() => JSON.parse(localStorage.getItem(CONFIG_KEY) ?? '{}').token).toBe('vt_device')
  // …the form shows it, so saving cannot write the old token back…
  await expect.poll(() => (document.querySelector('#sync-token') as HTMLInputElement | null)?.value).toBe('vt_device')
  // …and the clinic is told what happened.
  await expect.poll(() => document.body.textContent).toContain('This device now has its own token.')
  expect(calls).toContain('POST https://sync.test/v1/sync/devices')
})
