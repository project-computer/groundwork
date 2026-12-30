import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'
import { captureScene, seedScene } from '../support/scenes'

/**
 * Product-page scenes: every page and key dialog is exercised with seeded,
 * deterministic records, asserted, and captured into docs/screenshots/web/.
 * Local-only documents (clinic + pharmacy) are seeded through localStorage.
 */

test.use({
  viewport: { width: 1440, height: 900 },
  timezoneId: 'Asia/Bangkok',
  locale: 'en-US',
  colorScheme: 'light',
})

test.describe.configure({ timeout: 120_000 })

const PHOTO_FIXTURE = fileURLToPath(new URL('../fixtures/patient-photo.png', import.meta.url))

const nav = (page: Page) => page.getByRole('navigation', { name: 'Main navigation' })

const openApp = async (page: Page, options?: Parameters<typeof seedScene>[1]) => {
  await seedScene(page, options)
  await page.goto('/')
  await expect(nav(page)).toBeVisible()
}

const go = async (page: Page, name: string) => {
  await nav(page).getByRole('button', { name, exact: true }).click()
}

test('first-run onboarding scene', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('onboarding-start')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Patient records, clinical notes and pharmacy in one place.' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Set up your clinic' })).toBeVisible()
  await captureScene(page, 'web', 'onboarding', { fullPage: false })

  // Appearance is selectable before the workspace exists; it persists for the app.
  await page.getByRole('button', { name: 'dark', exact: true }).click()
  await expect(page.locator('html')).toHaveClass(/dark/)
  await expect(page.getByRole('button', { name: 'dark', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'light', exact: true }).click()
  await expect(page.locator('html')).toHaveClass(/light/)
})

test('clinic records: patients, profile tabs, inline photo, visits and encounters', async ({ page }) => {
  await openApp(page)
  await expect(page.getByTestId('patient-row')).toHaveCount(2)
  await captureScene(page, 'web', 'patients')

  await page.getByTestId('patient-row').filter({ hasText: 'Mali' }).click()
  await expect(page.getByTestId('profile-name')).toHaveText('Mali')
  await captureScene(page, 'web', 'patient-overview')

  await page.getByTestId('tab-history').click()
  await expect(page.getByTestId('history-row').first()).toBeVisible()
  await captureScene(page, 'web', 'patient-visit-history')

  // Documents & photos: upload the fixture photo and check it reads inline
  // (full flow, aspect ratio preserved), not as a cropped tile.
  await page.getByTestId('tab-files').click()
  await expect(page.getByTestId('attachment-grid')).toBeVisible()
  await page.getByTestId('photo-input').setInputFiles(PHOTO_FIXTURE)
  const attachDialog = page.getByRole('dialog', { name: 'Attach photo' })
  await expect(attachDialog).toBeVisible()
  await attachDialog.getByLabel('Caption (optional)').fill('Skin lesion - left flank')
  await attachDialog.getByTestId('attach-confirm').click()
  await expect(attachDialog).toBeHidden()
  const inlinePhoto = page.locator('.doc-figure img')
  await expect(inlinePhoto).toBeVisible()
  await expect.poll(() => inlinePhoto.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(0)
  const ratio = await inlinePhoto.evaluate((img) => {
    const rect = img.getBoundingClientRect()
    return { rendered: rect.width / rect.height, natural: (img as HTMLImageElement).naturalWidth / (img as HTMLImageElement).naturalHeight }
  })
  expect(Math.abs(ratio.rendered - ratio.natural)).toBeLessThan(0.05)
  await expect(page.locator('.attachment-tile')).toHaveCount(0)
  await captureScene(page, 'web', 'patient-documents')

  await go(page, 'Visits')
  await expect(page.getByTestId('visit-row')).toHaveCount(3)
  await captureScene(page, 'web', 'visits')

  // Finalized visit: read-only lock, local-time finalized banner and amendment.
  await page.getByTestId('visit-row').filter({ hasText: 'Annual health check and vaccination' }).click()
  await expect(page.getByTestId('encounter')).toHaveAttribute('data-status', 'finalized')
  await page.getByTestId('layout-single').click()
  await expect(page.getByTestId('encounter-document')).toBeVisible()
  await expect(page.getByText(/Finalized 09:40/)).toBeVisible()
  await expect(page.getByText('02:40')).toHaveCount(0)
  await expect(page.getByText('10:05').first()).toBeVisible()
  await captureScene(page, 'web', 'encounter-finalized')

  await page.getByTestId('open-review').click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await captureScene(page, 'web', 'encounter-review-dialog', { fullPage: false })
  await page.getByRole('dialog').getByRole('button', { name: /Close/ }).first().click()

  // Draft visit: the editable split clinical record.
  await page.getByRole('button', { name: 'Back to patient profile' }).click()
  await go(page, 'Visits')
  await page.getByTestId('visit-row').filter({ hasText: 'Vomiting since yesterday evening' }).click()
  await expect(page.getByTestId('encounter')).toHaveAttribute('data-status', 'draft')
  await page.getByTestId('layout-split').click()
  await expect(page.getByTestId('cc-input')).toBeVisible()
  await captureScene(page, 'web', 'encounter-draft')

  // One box: paste a screenshot into the note text and render it inline.
  await page.getByTestId('layout-single').click()
  const single = page.getByTestId('single-input')
  await expect(single).toBeVisible()
  await single.evaluate((element, base64) => {
    const textarea = element as HTMLTextAreaElement
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))
    const file = new File([bytes], 'pasted-photo.png', { type: 'image/png' })
    const data = new DataTransfer()
    data.items.add(file)
    const caret = textarea.value.includes('\nFollow-up:') ? textarea.value.indexOf('\nFollow-up:') : textarea.value.length
    textarea.focus()
    textarea.setSelectionRange(caret, caret)
    const event = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'clipboardData', { value: data })
    textarea.dispatchEvent(event)
  }, readFileSync(PHOTO_FIXTURE).toString('base64'))
  await expect(single).toHaveValue(/!\[Pasted image\]\(attachment:[A-Za-z0-9-]+\)/)
  const stripImage = page.locator('.note-inline-block .note-image img').first()
  await expect(stripImage).toBeVisible()
  await expect.poll(() => stripImage.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(0)
  await page.getByTestId('note-preview').click()
  const preview = page.getByTestId('note-preview-view')
  await expect(preview).toBeVisible()
  await expect(preview.locator('.note-image img').first()).toBeVisible()
  await expect(preview).not.toContainText('attachment:')
  await expect.poll(() => preview.locator('.note-image img').first().evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(0)
  await captureScene(page, 'web', 'encounter-note-image')
})

test('appointments: day, week, month, details, clash warning and queue', async ({ page }) => {
  await openApp(page)
  await go(page, 'Appointments')
  await expect(page.getByRole('heading', { name: 'Appointments & queue' })).toBeVisible()
  await expect(page.locator('[data-appt-id="a-1"]')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Waiting queue' })).toBeVisible()
  await captureScene(page, 'web', 'appointments-day')

  await page.getByRole('button', { name: 'Week', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Week overview' })).toBeVisible()
  await captureScene(page, 'web', 'appointments-week')

  await page.getByRole('button', { name: 'Month', exact: true }).click()
  await expect(page.locator('.month-grid')).toBeVisible()
  await captureScene(page, 'web', 'appointments-month')

  await page.getByRole('button', { name: 'Day', exact: true }).click()
  await page.locator('[data-appt-id="a-2"]').click()
  const details = page.getByRole('dialog', { name: 'Appointment details' })
  await expect(details).toBeVisible()
  await expect(details.getByText('Second opinion')).toBeVisible()
  await captureScene(page, 'web', 'appointment-details', { fullPage: false })
  await details.getByRole('button', { name: 'Close appointment details' }).click()

  // Booking dialog: default slot + the clash warning against Dr. Pim at 10:00.
  await page.getByRole('button', { name: 'Book appointment' }).first().click()
  const booking = page.getByRole('dialog', { name: 'Book appointment' })
  await expect(booking).toBeVisible()
  await booking.getByLabel('Reason').fill('Dental check')
  await captureScene(page, 'web', 'appointments-booking', { fullPage: false })
  await booking.getByLabel('Veterinarian (optional)').fill('Dr. Pim Chaiyasit')
  await expect(booking.getByRole('alert')).toContainText('Dr. Pim Chaiyasit is already booked at 10:00')
  await captureScene(page, 'web', 'appointments-clash', { fullPage: false })
})

test('pharmacy: every workspace tab renders and captures', async ({ page }) => {
  const pageErrors: string[] = []
  page.on('pageerror', (error) => pageErrors.push(error.message))
  await openApp(page)
  await go(page, 'Pharmacy')
  await expect(page.getByRole('heading', { name: 'Pharmacy', exact: true })).toBeVisible()

  const tabs = [
    'Overview',
    'POS',
    'Inventory',
    'Products',
    'Dispensing',
    'Billing',
    'Purchasing',
    'Suppliers',
    'Reports',
    'Compliance',
    'Settings',
  ]
  for (const tab of tabs) {
    // Sequential on purpose: each tab is a separate product scene.
    // oxlint-disable-next-line no-await-in-loop
    await page.getByRole('tab', { name: tab, exact: true }).click()
    // oxlint-disable-next-line no-await-in-loop
    await expect(page.getByRole('tab', { name: tab, exact: true })).toHaveAttribute('aria-selected', 'true')
    // oxlint-disable-next-line no-await-in-loop
    await captureScene(page, 'web', `pharmacy-${tab.toLowerCase()}`)
  }

  // Reports regression: product name and "sold" count stack as two lines
  // instead of running together ("Amoxicillin 250 mg2 sold").
  await page.getByRole('tab', { name: 'Reports', exact: true }).click()
  const firstProduct = page.locator('.pharmacy-rows .cell-stack').first()
  await expect(firstProduct).toContainText('Amoxicillin 250 mg')
  const direction = await firstProduct.evaluate((element) => getComputedStyle(element).flexDirection)
  expect(direction).toBe('column')
  expect(pageErrors).toEqual([])
})

test('settings: profile, synchronization, backup and import scenes', async ({ page }) => {
  await openApp(page)
  await go(page, 'Settings')
  await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible()
  await captureScene(page, 'web', 'settings-profile', { fullPage: false })

  await page.getByRole('heading', { name: 'Synchronization' }).scrollIntoViewIfNeeded()
  await captureScene(page, 'web', 'settings-sync', { fullPage: false })

  await page.getByRole('heading', { name: 'Backup & restore' }).scrollIntoViewIfNeeded()
  await captureScene(page, 'web', 'settings-backup', { fullPage: false })

  await page.getByRole('heading', { name: 'Import records' }).scrollIntoViewIfNeeded()
  await captureScene(page, 'web', 'settings-import', { fullPage: false })
})

test('dark theme and Thai locale scenes', async ({ page }) => {
  await openApp(page, { theme: 'dark' })
  await expect(page.locator('html')).toHaveClass(/dark/)
  await captureScene(page, 'web', 'patients-dark', { fullPage: false })

  await page.getByRole('button', { name: 'Switch language to Thai' }).click()
  await expect(page.locator('html')).toHaveAttribute('lang', 'th')
  await expect(page.getByText('Local data')).toHaveCount(0)
  // Settings is the last sidebar entry; its label (and nav name) is localized now.
  await page.locator('nav.main-nav .nav-item').last().click()
  await expect(page.getByText('JSON file with patients')).toHaveCount(0)
  await expect(page.getByText('Share clinical records between the computers in the clinic.')).toHaveCount(0)
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  await captureScene(page, 'web', 'settings-thai', { fullPage: false })
})
