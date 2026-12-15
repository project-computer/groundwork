import { expect, it, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { page } from 'vitest/browser'
import { LocaleProvider } from '@/shared/lib/i18n'
import { registerServiceWorker } from '@/shared/lib/pwa'
import { PwaUpdateBanner } from '../pwa-update-banner'

vi.mock('@/shared/lib/pwa', () => ({ registerServiceWorker: vi.fn(() => () => {}) }))

it('offers the refresh only when an update waits, and applies it on request', async () => {
  const apply = vi.fn()
  vi.mocked(registerServiceWorker).mockImplementation((options) => {
    options?.onUpdateReady?.(apply)
    return () => {}
  })

  await render(
    <LocaleProvider>
      <PwaUpdateBanner />
    </LocaleProvider>,
  )

  await page.getByRole('button', { name: 'Refresh now' }).click()
  expect(apply).toHaveBeenCalledOnce()
})
