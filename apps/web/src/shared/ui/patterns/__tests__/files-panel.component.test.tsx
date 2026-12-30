import '@/shared/styles/index.css'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, render } from 'vitest-browser-react'
import { page } from 'vitest/browser'
import { ClinicProvider, useClinic } from '@/app/store/store'
import { LocaleProvider } from '@/shared/lib/i18n'
import { deletePhoto, loadPhotoUrl, putPhoto } from '@/shared/api/photos'
import type { Patient } from '@/shared/domain/types'
import { seedDocument as persistDocument } from '@/test/document'
import { FilesPanel } from '../files-panel'

// 240x120 SVG: wide enough to assert the rendered aspect ratio (2:1).
const PHOTO_URL =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='240' height='120'%3E%3Crect width='240' height='120' fill='%23b44'/%3E%3C/svg%3E"

/**
 * Attaching the exact same file twice is refused by the reducer - and the
 * bytes stored for the refused attempt are deleted again instead of being
 * orphaned in IndexedDB forever (BUG-16). Photos render inline in the record
 * rather than as cropped tiles (md reader behaviour). Only the photo
 * transport is mocked; the store and reducer are real.
 */
vi.mock('@/shared/api/photos', () => ({
  PhotoError: class PhotoError extends Error {},
  putPhoto: vi.fn(async () => ({ storage: 'local-idb', mime: 'application/pdf', bytes: 10, contentHash: 'hash-1' })),
  deletePhoto: vi.fn(async () => {}),
  downscaleImage: vi.fn(async (file: File) => file),
  loadPhotoUrl: vi.fn(async () => PHOTO_URL),
}))

const seed = () =>
  persistDocument({
    clinic: { id: 'c-1', name: 'Files Clinic', timezone: 'Asia/Bangkok', currency: 'THB', setupComplete: true },
    owners: [{ id: 'o-1', name: 'Kanya', phone: '0810000000', version: 1 }],
    patients: [
      { id: 'p-1', ownerId: 'o-1', mrn: 'PT-2026-0001', name: 'Moo Daeng', species: 'Dog', breed: '', sex: 'Male', birthDate: '2021-03-12', allergies: [], medicalAlerts: [], version: 1 },
    ],
    appointments: [],
    visits: [],
    attachments: [
      {
        id: 'att-photo',
        patientId: 'p-1',
        kind: 'photo',
        caption: 'patient-photo',
        mime: 'image/svg+xml',
        bytes: 120,
        storage: 'local-idb',
        contentHash: 'hash-photo',
        createdAt: '2026-12-02T10:00:00.000Z',
      },
      {
        id: 'att-1',
        patientId: 'p-1',
        kind: 'document',
        caption: 'lab',
        mime: 'application/pdf',
        bytes: 10,
        storage: 'local-idb',
        contentHash: 'hash-1',
        createdAt: '2026-12-01T10:00:00.000Z',
      },
    ],
    audit: [],
  })

const Harness = () => {
  const { data, hydrated } = useClinic()
  const patient = data.patients[0] as Patient | undefined
  if (!hydrated || !patient) return null
  return <FilesPanel patient={patient} visits={[]} />
}

const renderPanel = async () => {
  await page.viewport(1280, 900)
  await seed()
  await render(
    <LocaleProvider>
      <ClinicProvider>
        <Harness />
      </ClinicProvider>
    </LocaleProvider>,
  )
  await expect.poll(() => document.querySelector('[data-testid="document-input"]')).not.toBeNull()
}

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.mocked(deletePhoto).mockClear()
  vi.mocked(putPhoto).mockClear()
  vi.mocked(loadPhotoUrl).mockClear()
})

it('renders photos inline in the record flow, preserving aspect ratio', async () => {
  await renderPanel()
  // The default (profile) list uses the same inline layout as the encounter.
  await expect.poll(() => document.querySelector('.doc-figure img')).not.toBeNull()
  const img = document.querySelector('.doc-figure img') as HTMLImageElement
  await expect.poll(() => img.complete && img.naturalWidth).toBeGreaterThan(0)
  expect(document.querySelector('.attachment-tile')).toBeNull()
  expect(document.querySelector('.attachment-grid')).toBeNull()
  const figure = document.querySelector('.doc-figure') as HTMLElement
  const image = img.getBoundingClientRect()
  const box = figure.getBoundingClientRect()
  expect(image.width).toBeLessThanOrEqual(box.width + 0.5)
  // 240x120 source renders at 2:1, not cropped into a fixed tile.
  expect(Math.abs(image.width / image.height - 2)).toBeLessThan(0.05)
  expect(document.querySelector('.doc-figure figcaption')?.textContent ?? '').toContain('patient-photo')
})

it('shows an inline missing-image placeholder when the photo bytes fail to load', async () => {
  vi.mocked(loadPhotoUrl).mockResolvedValueOnce('data:image/png;base64,AAAA')
  await renderPanel()
  await expect.poll(() => document.body.textContent ?? '').toContain('Image not found')
  const missing = document.querySelector('.doc-figure-missing')
  expect(missing).not.toBeNull()
  expect(missing?.textContent ?? '').toContain('patient-photo')
  // The document row still renders inline below it.
  expect(document.querySelectorAll('.doc-figure')).toHaveLength(2)
})

it('deletes the just-stored bytes when the duplicate attach is refused', async () => {
  await renderPanel()
  const input = document.querySelector('[data-testid="document-input"]') as HTMLInputElement
  const file = new File(['lab-bytes'], 'lab.pdf', { type: 'application/pdf' })
  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  input.dispatchEvent(new Event('change', { bubbles: true }))

  await page.getByTestId('attach-confirm').click()

  // The reducer refused the duplicate; the dialog explains it and the
  // freshly stored blob was deleted again rather than orphaned.
  await expect.poll(() => document.body.textContent ?? '').toContain('This exact file is already attached to this patient')
  await expect.poll(() => vi.mocked(deletePhoto).mock.calls.length).toBe(1)
  expect(vi.mocked(deletePhoto).mock.calls[0][0].id).not.toBe('att-1')
  // The dialog is still open for a different file or to cancel.
  expect(document.querySelector('[data-testid="attach-confirm"]')).not.toBeNull()
})
