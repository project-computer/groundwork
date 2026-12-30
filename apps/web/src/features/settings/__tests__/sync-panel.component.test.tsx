import '@/shared/styles/index.css'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, render } from 'vitest-browser-react'
import { page } from 'vitest/browser'
import { App } from '@/app/App'
import { createEmptyClinicState } from '@/shared/domain/types'

const STORAGE_KEY = 'vetcare:state:v1'
const CONFIG_KEY = 'vetcare:sync:config:v1'
const META_KEY = 'vetcare:sync:meta:v1'

const seed = () => {
  const state = createEmptyClinicState()
  state.clinic = { ...state.clinic, id: 'c-1', name: 'Sync Clinic', setupComplete: true }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

/** The sync server, as seen from the wire: only `fetch` is stubbed. */
const syncServer = () => {
  const calls: string[] = []
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    calls.push(`${method} ${url}`)
    if (method === 'POST' && url.endsWith('/v1/devices/enrol')) {
      return json(200, { device_id: 'dev-1', clinic_id: 'c-1', device_token: 'vt_device' })
    }
    if (method === 'GET' && url.endsWith('/v1/devices')) {
      return json(200, [
        { id: 'dev-1', name: 'Front desk', enrolled_at: '2026-12-08T00:00:00Z', last_seen_at: '2026-12-08T00:00:00Z', revoked_at: null },
      ])
    }
    if (method === 'POST' && url.endsWith('/v1/sync/push')) return json(200, { results: [], server_time: '2026-12-08T00:00:00Z' })
    if (method === 'GET' && url.includes('/v1/sync/pull')) {
      return json(200, { server_time: '2026-12-08T00:00:00Z', cursor: 0, owners: [], patients: [], visits: [], treatments: [], prescriptions: [], attachments: [], amendments: [] })
    }
    return json(404, { code: 'NOT_FOUND', message: 'not found' })
  })
  vi.stubGlobal('fetch', fetchMock)
  return calls
}

const setValue = (input: HTMLInputElement, value: string) => {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  setter?.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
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
  localStorage.removeItem(CONFIG_KEY)
  localStorage.removeItem(META_KEY)
  vi.unstubAllGlobals()
})

it('enrols this device with the clinic enrolment token and stores its own device token', async () => {
  const calls = syncServer()
  await openSettings()

  const urlInput = document.querySelector('#sync-url') as HTMLInputElement
  const nameInput = document.querySelector('#sync-device-name') as HTMLInputElement
  const tokenInput = document.querySelector('#sync-enrolment-token') as HTMLInputElement
  expect(urlInput).not.toBeNull()
  setValue(urlInput, 'https://sync.test')
  setValue(nameInput, 'Front desk')
  setValue(tokenInput, 'enrolment-secret')
  await page.getByTestId('sync-connect').click()

  await expect.poll(() => JSON.parse(localStorage.getItem(CONFIG_KEY) ?? '{}').token).toBe('vt_device')
  expect(JSON.parse(localStorage.getItem(CONFIG_KEY) ?? '{}')).toMatchObject({ url: 'https://sync.test', clinicId: 'c-1', deviceId: 'dev-1' })
  expect(calls).toContain('POST https://sync.test/v1/devices/enrol')
  await expect.poll(() => document.body.textContent).toContain('Front desk')
})
