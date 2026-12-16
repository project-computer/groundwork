import '@/shared/styles/index.css'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, render } from 'vitest-browser-react'
import { page } from 'vitest/browser'
import { LocaleProvider } from '@/shared/lib/i18n'
import { BackupPanel } from '../backup-panel'

/**
 * The restore confirmation must not promise a rollback backup the browser
 * build never creates (BUG-17). The data-tools seam is stubbed: only the
 * file picker / transport is mocked, the panel itself is real.
 */
const statusState = vi.hoisted(() => ({ value: { database: null, missingFiles: [] as string[] } }))

vi.mock('@/app/store/store', () => ({
  useClinic: () => ({ data: { clinic: { name: 'Mock Clinic' } } }),
  useDataTools: () => ({
    backup: async () => null,
    previewRestore: async () => ({
      manifest: {
        createdAt: '2026-12-01T10:00:00.000Z',
        clinic: { name: 'Mock Clinic' },
        counts: { patients: 1, visits: 2, attachments: 0 },
        missing: [],
      },
      confirm: async () => ({
        manifest: {
          createdAt: '2026-12-01T10:00:00.000Z',
          clinic: { name: 'Mock Clinic' },
          counts: { patients: 1, visits: 2, attachments: 0 },
          missing: [],
        },
      }),
    }),
    previewSnapshot: async () => {
      throw new Error('not used in this test')
    },
    snapshots: async () => [],
    status: async () => statusState.value,
  }),
}))

afterEach(() => {
  cleanup()
  localStorage.clear()
  statusState.value = { database: null, missingFiles: [] }
})

it('warns that restoring replaces the current data and keeps no browser rollback', async () => {
  await page.viewport(1280, 900)
  await render(
    <LocaleProvider>
      <BackupPanel />
    </LocaleProvider>,
  )
  await page.getByTestId('backup-restore').click()

  await expect.poll(() => document.body.textContent ?? '').toContain('Export a backup first')
  await expect.poll(() => document.body.textContent ?? '').toContain('in the browser no rollback is kept')
  await expect.poll(() => document.body.textContent ?? '').toContain('uploaded at the next sync')
  expect(document.body.textContent ?? '').not.toContain('a restore is always reversible')
})

it('shows database health and names the missing attachment files', async () => {
  statusState.value = { database: { ok: true, recoveredFrom: null }, missingFiles: ['att-1.jpg'] }
  await page.viewport(1280, 900)
  await render(
    <LocaleProvider>
      <BackupPanel />
    </LocaleProvider>,
  )
  await expect.poll(() => document.body.textContent ?? '').toContain('Local database: OK')
  await expect.poll(() => document.body.textContent ?? '').toContain('1 attachment files are missing')
  expect(document.body.textContent ?? '').toContain('att-1.jpg')
})
