import '@/shared/styles/index.css'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, render } from 'vitest-browser-react'
import { page } from 'vitest/browser'
import { ClinicProvider, useClinic } from '@/app/store/store'
import { LocaleProvider } from '@/shared/lib/i18n'
import { deletePhoto, putPhoto } from '@/shared/api/photos'
import type { Patient } from '@/shared/domain/types'
import { seedDocument as persistDocument } from '@/test/document'
import { FilesPanel } from '../files-panel'

/**
 * Attaching the exact same file twice is refused by the reducer — and the
 * bytes stored for the refused attempt are deleted again instead of being
 * orphaned in IndexedDB forever (BUG-16). Only the photo transport is
 * mocked; the store and reducer are real.
 */
vi.mock('@/shared/api/photos', () => ({
  PhotoError: class PhotoError extends Error {},
  putPhoto: vi.fn(async () => ({ storage: 'local-idb', mime: 'application/pdf', bytes: 10, contentHash: 'hash-1' })),
  deletePhoto: vi.fn(async () => {}),
  downscaleImage: vi.fn(async (file: File) => file),
  loadPhotoUrl: vi.fn(async () => null),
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

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.mocked(deletePhoto).mockClear()
  vi.mocked(putPhoto).mockClear()
})

it('deletes the just-stored bytes when the duplicate attach is refused', async () => {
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
