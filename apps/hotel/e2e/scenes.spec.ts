import { expect, test, type Page } from '@playwright/test'
import { installHotelApi } from './support/hotel-mock'
import { captureHotelScene } from './support/scenes'

/**
 * Hotel back-office scenes: every page and key dialog is driven against an
 * in-memory /v1 API with deterministic fixtures and captured into
 * docs/screenshots/hotel/.
 */

test.use({
  viewport: { width: 1440, height: 900 },
  timezoneId: 'Asia/Bangkok',
  locale: 'en-US',
  colorScheme: 'light',
})

test.describe.configure({ timeout: 120_000 })

const nav = (page: Page) => page.getByRole('navigation', { name: 'Main navigation' })

const openHotel = async (page: Page) => {
  await installHotelApi(page)
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Rooms', exact: true })).toBeVisible()
}

const go = async (page: Page, name: string) => {
  await nav(page).getByRole('button', { name, exact: true }).click()
}

test('room board and room types scenes', async ({ page }) => {
  await openHotel(page)
  await expect(page.locator('.room-card')).toHaveCount(5)
  await expect(page.getByRole('article', { name: 'Room 101' })).toContainText('Occupied')
  await expect(page.getByRole('article', { name: 'Room 101' })).toContainText('Somchai Jaidee')
  await expect(page.getByRole('article', { name: 'Room 103' })).toContainText('Cleaning')
  await expect(page.getByRole('article', { name: 'Room 104' })).toContainText('Out of order')
  await captureHotelScene(page, 'rooms-board')

  // Housekeeping transition on the board.
  const room102 = page.getByRole('article', { name: 'Room 102' })
  await room102.getByRole('button', { name: 'Mark out of order' }).click()
  await expect(room102).toContainText('Out of order')
  await room102.getByRole('button', { name: 'Mark available' }).click()
  await expect(room102).toContainText('Available')

  await page.getByRole('checkbox', { name: 'Show archived' }).check()
  await expect(page.getByRole('article', { name: 'Room 202' })).toContainText('Archived')
  await expect(page.locator('.room-card')).toHaveCount(6)
  await captureHotelScene(page, 'rooms-archived')

  await page.getByRole('button', { name: 'Add room' }).first().click()
  const roomDialog = page.getByRole('dialog', { name: 'Add room' })
  await expect(roomDialog).toBeVisible()
  await expect(roomDialog.getByRole('combobox', { name: 'Room type' })).toContainText('Deluxe Double')
  await captureHotelScene(page, 'room-dialog', { fullPage: false })
  await roomDialog.getByRole('button', { name: 'Close dialog' }).click()

  await go(page, 'Room types')
  await expect(page.getByRole('heading', { name: 'Room types', exact: true })).toBeVisible()
  await expect(page.locator('.page-wrap')).toContainText('Deluxe Double')
  await expect(page.locator('.page-wrap')).toContainText('Standard Twin')
  await captureHotelScene(page, 'room-types')

  // An in-use room type cannot be archived; the API refusal is surfaced.
  const standardTwinRow = page
    .locator('.room-types-table .table-row')
    .filter({ has: page.locator('strong', { hasText: /^Standard Twin$/ }) })
  await standardTwinRow.getByRole('button', { name: 'Archive' }).click()
  await expect(page.getByRole('alert')).toContainText('still has active rooms')

  await page.getByRole('button', { name: 'Add room type' }).first().click()
  const typeDialog = page.getByRole('dialog', { name: 'Add room type' })
  await expect(typeDialog).toBeVisible()
  await captureHotelScene(page, 'room-type-dialog', { fullPage: false })
  await typeDialog.getByRole('button', { name: 'Close dialog' }).click()
})

test('guests list, dialog and profile scenes', async ({ page }) => {
  await openHotel(page)
  await go(page, 'Guests')
  await expect(page.getByRole('heading', { name: 'Guests', exact: true })).toBeVisible()
  await expect(page.locator('.page-wrap')).toContainText('Somchai Jaidee')
  await captureHotelScene(page, 'guests')

  await page.getByRole('button', { name: 'Add guest' }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Add guest' })
  await expect(dialog).toBeVisible()
  await captureHotelScene(page, 'guest-dialog', { fullPage: false })
  await dialog.getByRole('button', { name: 'Close dialog' }).click()

  // Search narrows the list, then a row opens the guest profile with stays.
  await page.getByRole('searchbox', { name: 'Search guests' }).fill('Anna')
  await expect(page.locator('.table-row')).toHaveCount(1)
  await page.locator('.table-row').click()
  const profile = page.getByRole('dialog', { name: 'Anna Müller' })
  await expect(profile).toBeVisible()
  await expect(profile).toContainText('anna.muller@example.com')
  await expect(profile).toContainText('German')
  await expect(profile).toContainText('Room 102')
  await captureHotelScene(page, 'guest-profile', { fullPage: false })
})

test('bookings list, lifecycle and new-booking dialogs', async ({ page }) => {
  await openHotel(page)
  await go(page, 'Bookings')
  await expect(page.getByRole('heading', { name: 'Bookings', exact: true })).toBeVisible()
  await expect(page.locator('.bookings-table .table-row')).toHaveCount(5)
  await captureHotelScene(page, 'bookings')

  // A checked-in stay: detail shows the check-out action.
  await page.locator('.bookings-table .table-row').filter({ has: page.locator('strong', { hasText: /^101$/ }) }).click()
  const stay = page.getByRole('dialog')
  await expect(stay).toBeVisible()
  await expect(stay).toContainText('Checked in')
  await expect(stay.getByRole('button', { name: 'Check out' })).toBeVisible()
  await captureHotelScene(page, 'booking-detail', { fullPage: false })
  await stay.getByRole('button', { name: 'Close dialog' }).click()

  // Reserved -> checked in -> checked out moves the room to cleaning.
  await page.getByRole('button', { name: 'Reserved', exact: true }).click()
  await expect(page.locator('.bookings-table .table-row')).toHaveCount(1)
  await page.locator('.bookings-table .table-row').click()
  const reserved = page.getByRole('dialog')
  await expect(reserved).toContainText('Reserved')
  await captureHotelScene(page, 'booking-reserved-detail', { fullPage: false })
  await reserved.getByRole('button', { name: 'Check in' }).click()
  await expect(reserved.getByRole('button', { name: 'Check out' })).toBeVisible()
  await reserved.getByRole('button', { name: 'Check out' }).click()
  await expect(reserved).toContainText('Checked out')
  await reserved.getByRole('button', { name: 'Close dialog' }).click()

  await page.getByRole('button', { name: 'All', exact: true }).click()
  await go(page, 'Rooms')
  await expect(page.getByRole('article', { name: 'Room 102' })).toContainText('Cleaning')

  await go(page, 'Bookings')
  await page.getByRole('button', { name: 'New booking' }).click()
  const dialog = page.getByRole('dialog', { name: 'New booking' })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('combobox', { name: 'Guest' }).click()
  await page.getByRole('option', { name: /Anna Müller/ }).click()
  await dialog.getByRole('combobox', { name: 'Room' }).click()
  const roomOption = page.getByRole('option', { name: /201 · Standard Twin/ })
  await expect(roomOption).toBeVisible()
  await roomOption.click()
  await expect(dialog.getByLabel('Nightly rate (THB)')).toHaveValue('1200.00')
  await expect(dialog).toContainText('THB 1,200.00')
  await captureHotelScene(page, 'booking-dialog', { fullPage: false })
  await dialog.getByRole('button', { name: 'Book room' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.locator('.bookings-table .table-row')).toHaveCount(6)
})

test('settings scene and JSON export', async ({ page }) => {
  await openHotel(page)
  await go(page, 'Settings')
  await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible()
  await expect(page.getByLabel('Hotel name')).toHaveValue('Sathorn Grand Hotel')
  await captureHotelScene(page, 'settings')

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download JSON' }).click(),
  ])
  expect(download.suggestedFilename()).toMatch(/^hotel-export-\d{4}-\d{2}-\d{2}\.json$/)
  await expect(page.getByText(/Downloaded hotel-export-/)).toBeVisible()

  await page.getByLabel('Hotel name').fill('Sathorn Grand Hotel & Spa')
  await page.getByRole('button', { name: 'Save settings' }).click()
  await expect(page.getByText('Hotel settings saved.')).toBeVisible()
  await expect(page.locator('.brand strong')).toHaveText('Sathorn Grand Hotel & Spa')
})

test('Thai locale and dark theme scenes', async ({ page }) => {
  await installHotelApi(page)
  await page.addInitScript(() => {
    window.localStorage.setItem('hotel.theme', 'dark')
    window.localStorage.setItem('hotel.locale', 'th')
  })
  await page.goto('/')
  await expect(page.locator('html')).toHaveClass(/dark/)
  await expect(page.locator('html')).toHaveAttribute('lang', 'th')
  await expect(page.locator('.page-wrap')).not.toContainText('The room board')
  await captureHotelScene(page, 'rooms-thai-dark', { fullPage: false })
})
