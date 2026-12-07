import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { App } from '@/app/App'
import { seedState } from '@/lib/vet/seed'

// Mobile shell detection happens at provider init; the mock is hoisted so the
// store's `createInitialSession()` sees a mobile device. The layering rule
// forbids importing `@/lib/platform` from UI (even tests under features/).
vi.mock('@/lib/platform', () => ({ isTauri: () => false, isMobilePlatform: () => true }))

/**
 * Mobile capability truthfulness (issue 0002): the shell has no server and no
 * sidecar on Android/iOS, so Settings must stop talking about the clinic
 * server, cloud sync and "this computer" — the store exposes the device kind
 * and the UI renders from that (no `platform` imports in views).
 */

const STORAGE_KEY = 'clinicbook:state:v1'

let container: HTMLDivElement
let root: Root

const renderApp = () => {
  window.localStorage.clear()
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(seedState))
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  act(() => {
    root.render(<App />)
  })
}

const clickSettings = () => {
  const button = [...container.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Settings')
  if (!button) throw new Error('Settings nav button not found')
  act(() => {
    button.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
  })
}

const bodyText = () => container.textContent ?? ''

beforeEach(() => {
  renderApp()
})

afterEach(() => {
  act(() => {
    root.unmount()
  })
  container.remove()
  window.localStorage.clear()
  vi.restoreAllMocks()
})

describe('mobile shell (issue 0002)', () => {
  it('reports the connection truthfully as on-device', async () => {
    await vi.waitFor(() => {
      expect(bodyText()).toContain('Dashboard')
    })
    expect(bodyText()).toContain('On this device')
    expect(bodyText()).not.toContain('Local server')
  })

  it('hides cloud-sync controls and sidecar backup copy in Settings', async () => {
    await vi.waitFor(() => {
      expect(bodyText()).toContain('Dashboard')
    })
    clickSettings()

    await vi.waitFor(() => {
      expect(bodyText()).toContain('Portability & recovery')
    })
    expect(bodyText()).toContain('Clinic records are stored on this device — no server is used.')
    expect(bodyText()).not.toContain('Cloud synchronization')
    expect(bodyText()).not.toContain('Available on Cloud plan')
    expect(bodyText()).toContain('Runs only in the desktop app')
    expect(bodyText()).toContain('Desktop only')
    expect(bodyText()).not.toContain('this computer')

    // The sidecar-backed daily backup toggle does not exist on mobile.
    expect(container.querySelector('.auto-backup-toggle')).toBeNull()
  })
})
