import '@/shared/styles/index.css'
import { afterEach, expect, it } from 'vitest'
import { cleanup, render } from 'vitest-browser-react'
import { page } from 'vitest/browser'
import { ClinicProvider, useClinic } from '@/app/store/store'
import { LocaleProvider } from '@/shared/lib/i18n'
import { Encounter } from '@/features/visits/encounter'
import { newVisit, type ClinicState } from '@/shared/domain/types'
import { readDocument, seedDocument as persistDocument } from '@/test/document'
import photoUrl from '../../../../e2e/fixtures/patient-photo.png'

/**
 * Pasted screenshots become visit-linked photo attachments and embed in the
 * note text as `![alt](attachment:<id>)` tokens. The One box Preview renders
 * them inline (md-reader style), Split fields show them under the field, and
 * a missing attachment keeps a labelled placeholder.
 */

const pngFile = async (name = 'screenshot.png'): Promise<File> => {
  const response = await fetch(photoUrl)
  return new File([await response.blob()], name, { type: 'image/png' })
}

const seed = (patch: Partial<ReturnType<typeof newVisit>> = {}) => {
  const visit = { ...newVisit('v-1', 'p-1', new Date().toISOString()), cc: 'Vomiting for 2 days', ...patch }
  const state: ClinicState = {
    clinic: { id: 'c-1', name: 'Note Images Clinic', timezone: 'Asia/Bangkok', currency: 'THB', setupComplete: true },
    owners: [{ id: 'o-1', name: 'Kanya', phone: '0810000000', version: 1 }],
    patients: [
      {
        id: 'p-1',
        ownerId: 'o-1',
        mrn: 'PT-2026-0001',
        name: 'Moo Daeng',
        species: 'Dog',
        breed: '',
        sex: 'Male',
        birthDate: '2021-03-12',
        allergies: [],
        medicalAlerts: [],
        version: 1,
      },
    ],
    appointments: [],
    visits: [visit],
    attachments: [],
    audit: [],
  }
  return persistDocument(state)
}

const Harness = () => {
  const { data, hydrated } = useClinic()
  const visit = data.visits[0]
  const patient = data.patients[0]
  if (!hydrated || !visit || !patient) return null
  return <Encounter visit={visit} patient={patient} onBackToProfile={() => {}} onCloseVisit={() => {}} />
}

const renderEncounter = async () => {
  await page.viewport(1280, 900)
  await render(
    <LocaleProvider>
      <ClinicProvider>
        <Harness />
      </ClinicProvider>
    </LocaleProvider>,
  )
  await expect.poll(() => document.querySelector('[data-testid="encounter"]')).not.toBeNull()
}

const pasteImage = (textarea: HTMLTextAreaElement, caret: number, file: File) => {
  textarea.focus()
  textarea.setSelectionRange(caret, caret)
  const data = new DataTransfer()
  data.items.add(file)
  const event = new Event('paste', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', { value: data })
  textarea.dispatchEvent(event)
}

const savedState = async () => {
  const saved = await readDocument<ClinicState>()
  return saved
}

afterEach(() => {
  cleanup()
  localStorage.clear()
})

it('pastes an image into the One box note and renders it inline in Preview', async () => {
  await seed()
  await renderEncounter()
  await page.getByTestId('layout-single').click()
  await expect.poll(() => document.querySelector('[data-testid="single-input"]')).not.toBeNull()
  const textarea = document.querySelector<HTMLTextAreaElement>('[data-testid="single-input"]')!
  const caret = textarea.value.indexOf('Hx: ') + 4
  pasteImage(textarea, caret, await pngFile())

  await expect.poll(() => textarea.value).toContain('![Pasted image](attachment:')
  const token = /!\[Pasted image\]\(attachment:([A-Za-z0-9-]+)\)/.exec(textarea.value)
  expect(token).not.toBeNull()
  const attachmentId = token![1]

  // The live strip below the editor shows the pasted picture right away.
  await expect.poll(() => document.querySelector(`.note-inline-block .note-image[data-attachment-id="${attachmentId}"] img`)).not.toBeNull()
  const stripImage = document.querySelector<HTMLImageElement>(`.note-inline-block img`)!
  await expect.poll(() => stripImage.complete && stripImage.naturalWidth).toBeGreaterThan(0)

  // Saved as a visit-linked photo attachment; the note token persists in Hx.
  await expect.poll(async () => (await savedState())?.attachments.length, { timeout: 4000 }).toBe(1)
  const saved = await savedState()
  const attachment = saved!.attachments[0]
  expect(attachment).toMatchObject({ id: attachmentId, patientId: 'p-1', visitId: 'v-1', kind: 'photo', caption: 'Pasted image' })
  expect(attachment.bytes).toBeGreaterThan(0)
  expect(attachment.uploadStatus).toBe('pending')
  expect(saved!.visits[0].hx).toContain(token![0])

  // Preview renders the same text with the picture inline at its position.
  await page.getByTestId('note-preview').click()
  await expect.poll(() => document.querySelector('[data-testid="note-preview-view"]')).not.toBeNull()
  const previewImage = document.querySelector<HTMLImageElement>(`[data-testid="note-preview-view"] .note-image[data-attachment-id="${attachmentId}"] img`)
  expect(previewImage).not.toBeNull()
  await expect.poll(() => previewImage!.complete && previewImage!.naturalWidth).toBeGreaterThan(0)
  const viewText = document.querySelector('[data-testid="note-preview-view"]')?.textContent ?? ''
  expect(viewText).toContain('Hx:')
  expect(viewText).not.toContain('attachment:')
})

it('shows pasted images under the section field in Split layout', async () => {
  await seed()
  await renderEncounter()
  const history = document.querySelector<HTMLTextAreaElement>('[data-testid="hx-input"]')!
  pasteImage(history, 0, await pngFile())

  await expect.poll(() => (document.querySelector('[data-testid="hx-input"]') as HTMLTextAreaElement | null)?.value ?? '').toContain('![Pasted image](attachment:')
  await expect.poll(() => document.querySelector('#section-hx .note-image img')).not.toBeNull()
  const image = document.querySelector<HTMLImageElement>('#section-hx .note-image img')!
  await expect.poll(() => image.complete && image.naturalWidth).toBeGreaterThan(0)
  await expect.poll(async () => (await savedState())?.visits[0].hx ?? '').toContain('![Pasted image](attachment:')
})

it('renders a labelled inline placeholder when an attachment is gone', async () => {
  await seed({ hx: 'Wound check ![Old photo](attachment:att-gone)' })
  await renderEncounter()
  // Split fields show the inline content in place of the raw textarea when read-only
  // or the inline strip while editing; the missing reference is labelled either way.
  await expect.poll(() => document.querySelector('#section-hx .note-image-missing')).not.toBeNull()
  expect(document.querySelector('#section-hx .note-image-missing')?.textContent ?? '').toContain('Image not found')
  expect(document.querySelector('#section-hx .note-image-missing')?.textContent ?? '').toContain('Old photo')
  await expect.poll(async () => (await savedState())?.visits[0].hx).toContain('attachment:att-gone')
})
