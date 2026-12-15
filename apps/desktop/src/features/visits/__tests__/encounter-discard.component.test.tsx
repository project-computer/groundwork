import '@/shared/styles/index.css'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, render } from 'vitest-browser-react'
import { page } from 'vitest/browser'
import { ClinicProvider, useClinic } from '@/app/store/store'
import { LocaleProvider } from '@/shared/lib/i18n'
import { deletePhoto } from '@/shared/api/photos'
import { Encounter } from '@/features/visits/encounter'
import { readDocument, seedDocument as persistDocument } from '@/test/document'

/**
 * Discarding a visit removes its attachments' bytes from this computer,
 * exactly as the discard dialog promises (BUG-16). Only the photo
 * transport is mocked; the store and reducer are real.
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
    clinic: { id: 'c-1', name: 'Discard Clinic', timezone: 'Asia/Bangkok', currency: 'THB', setupComplete: true },
    owners: [{ id: 'o-1', name: 'Kanya', phone: '0810000000', version: 1 }],
    patients: [
      { id: 'p-1', ownerId: 'o-1', mrn: 'PT-2026-0001', name: 'Moo Daeng', species: 'Dog', breed: '', sex: 'Male', birthDate: '2021-03-12', allergies: [], medicalAlerts: [], version: 1 },
    ],
    appointments: [],
    visits: [
      {
        id: 'v-1',
        patientId: 'p-1',
        openedAt: new Date().toISOString(),
        cc: 'Vomiting for 2 days',
        hx: '',
        pe: { weightKg: '', tempC: '', heartRate: '', respRate: '', notes: '' },
        assessment: { notes: '', diagnoses: [] },
        tx: { items: [] },
        rx: { items: [] },
        plan: { text: '' },
        version: 1,
      },
    ],
    attachments: [
      {
        id: 'att-1',
        patientId: 'p-1',
        visitId: 'v-1',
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
  const visit = data.visits[0]
  const patient = data.patients[0]
  if (!hydrated || !visit || !patient) return null
  return <Encounter visit={visit} patient={patient} onBackToProfile={() => {}} onCloseVisit={() => {}} />
}

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.mocked(deletePhoto).mockClear()
})

it('deletes the discarded visit attachments bytes', async () => {
  await page.viewport(1280, 900)
  await seed()
  await render(
    <LocaleProvider>
      <ClinicProvider>
        <Harness />
      </ClinicProvider>
    </LocaleProvider>,
  )
  await expect.poll(() => document.querySelector('[data-testid="encounter"]')).not.toBeNull()

  await page.getByRole('button', { name: 'Discard', exact: true }).click()
  await page.getByRole('button', { name: 'Discard visit' }).click()

  await expect.poll(() => vi.mocked(deletePhoto).mock.calls.length).toBe(1)
  expect(vi.mocked(deletePhoto).mock.calls[0][0].id).toBe('att-1')
  await expect.poll(async () => (await readDocument<{ visits?: unknown[] }>())?.visits?.length ?? -1).toBe(0)
})
