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
const manifestState = vi.hoisted(() => ({
  value: {
    createdAt: '2026-12-01T10:00:00.000Z',
    clinic: { name: 'Mock Clinic' },
    counts: { patients: 1, visits: 2, attachments: 0 },
    missing: [] as string[],
  } as { createdAt: string; version?: number; pharmacySha256?: string; pharmacyCounts?: Record<string, number>; clinic: { name: string }; counts: Record<string, number>; missing: string[] },
}))
const snapshotsState = vi.hoisted(() => ({ value: [] as Array<{ file: string; path: string; manifest: never }> }))

vi.mock('@/app/store/store', () => ({
  useClinic: () => ({ data: { clinic: { name: 'Mock Clinic' } } }),
  useDataTools: () => ({
    backup: async () => null,
    previewRestore: async () => ({
      manifest: manifestState.value,
      confirm: async () => ({
        manifest: manifestState.value,
        hasPharmacyRecords: (manifestState.value.version ?? 1) >= 2 && !!manifestState.value.pharmacySha256,
      }),
    }),
    previewSnapshot: async () => {
      const manifest = snapshotsState.value[0]?.manifest ?? { createdAt: '2026-12-10T09:00:00.000Z', clinic: { name: 'Mock Clinic' }, counts: { patients: 1, visits: 2, attachments: 0 }, missing: [] }
      return { manifest, confirm: async () => ({ manifest }) }
    },
    snapshots: async () => snapshotsState.value,
    status: async () => statusState.value,
  }),
}))

afterEach(() => {
  cleanup()
  localStorage.clear()
  statusState.value = { database: null, missingFiles: [] }
  snapshotsState.value = []
  manifestState.value = {
    createdAt: '2026-12-01T10:00:00.000Z',
    clinic: { name: 'Mock Clinic' },
    counts: { patients: 1, visits: 2, attachments: 0 },
    missing: [],
  }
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

it('lists daily snapshots and previews a restore from one', async () => {
  snapshotsState.value = [
    {
      file: 'vetcare-snapshot-2026-12-10.zip',
      path: '/data/snapshots/vetcare-snapshot-2026-12-10.zip',
      manifest: { createdAt: '2026-12-10T09:00:00.000Z', clinic: { name: 'Mock Clinic' }, counts: { patients: 3, visits: 5, attachments: 1 }, missing: [] } as never,
    },
  ]
  await page.viewport(1280, 900)
  await render(
    <LocaleProvider>
      <BackupPanel />
    </LocaleProvider>,
  )
  await expect.poll(() => document.body.textContent ?? '').toContain('Daily snapshots')
  expect(document.body.textContent ?? '').toContain('3 patients · 5 visits · 1 attachments')
  await page.getByTestId('snapshot-restore').click()
  await expect.poll(() => document.body.textContent ?? '').toContain('This will replace everything on this computer')
  await expect.poll(() => document.body.textContent ?? '').toContain('This backup has no pharmacy records.')
})

it('shows both counts on a snapshot row taken after the pharmacy joined snapshots', async () => {
  snapshotsState.value = [
    {
      file: 'snapshot-2026-12-10.zip',
      path: '/data/snapshots/snapshot-2026-12-10.zip',
      manifest: {
        version: 2,
        pharmacySha256: 'a'.repeat(64),
        pharmacyCounts: { products: 4, sales: 7 },
        createdAt: '2026-12-10T09:00:00.000Z',
        clinic: { name: 'Mock Clinic' },
        counts: { patients: 3, visits: 5, attachments: 1 },
        missing: [],
      } as never,
    },
  ]
  await page.viewport(1280, 900)
  await render(
    <LocaleProvider>
      <BackupPanel />
    </LocaleProvider>,
  )
  await expect.poll(() => document.body.textContent ?? '').toContain('Daily snapshots')
  expect(document.body.textContent ?? '').toContain('3 patients · 5 visits · 1 attachments · 4 products · 7 sales')
  await page.getByTestId('snapshot-restore').click()
  await expect.poll(() => document.body.textContent ?? '').toContain('This will replace everything on this computer')
  expect(document.body.textContent ?? '').not.toContain('This backup has no pharmacy records.')
})

it('warns that a clinic-only backup has no pharmacy records, before and after restoring it', async () => {
  await page.viewport(1280, 900)
  await render(
    <LocaleProvider>
      <BackupPanel />
    </LocaleProvider>,
  )
  await page.getByTestId('backup-restore').click()
  await expect.poll(() => document.body.textContent ?? '').toContain('This backup has no pharmacy records')
  await page.getByTestId('backup-restore-confirm').click()
  await expect.poll(() => document.body.textContent ?? '').toContain('current pharmacy records were left unchanged')
})

it('shows the pharmacy counts for a v2 backup and no clinic-only warning', async () => {
  manifestState.value = {
    version: 2,
    pharmacySha256: 'a'.repeat(64),
    pharmacyCounts: { products: 4, sales: 7 },
    createdAt: '2026-12-01T10:00:00.000Z',
    clinic: { name: 'Mock Clinic' },
    counts: { patients: 1, visits: 2, attachments: 0 },
    missing: [],
  }
  await page.viewport(1280, 900)
  await render(
    <LocaleProvider>
      <BackupPanel />
    </LocaleProvider>,
  )
  await page.getByTestId('backup-restore').click()
  await expect.poll(() => document.body.textContent ?? '').toContain('4 products · 7 sales')
  expect(document.body.textContent ?? '').not.toContain('This backup has no pharmacy records')
})
