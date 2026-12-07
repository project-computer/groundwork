import '@/shared/styles/index.css'
import { afterEach, expect, it } from 'vitest'
import { cleanup, render } from 'vitest-browser-react'
import { page } from 'vitest/browser'
import { App } from '@/app/App'
import { newVisit } from '@/shared/domain/types'

/**
 * The review dialog has two exits: "Return to edit" goes back to the same
 * encounter, while the primary Close ends the visit session and returns to
 * the visits list, so leaving review is a visible page change.
 */

const STORAGE_KEY = 'vetcare:state:v1'

const seed = () =>
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      clinic: { id: 'c-1', name: 'Review Clinic', timezone: 'Asia/Bangkok', currency: 'THB', setupComplete: true },
      owners: [{ id: 'o-1', name: 'Kanya', phone: '0810000000', version: 1 }],
      patients: [{ id: 'p-1', ownerId: 'o-1', mrn: 'PT-2026-0001', name: 'Moo Daeng', species: 'Dog', breed: '', sex: 'Male', birthDate: '2021-03-12', allergies: [], medicalAlerts: [], version: 1 }],
      appointments: [],
      visits: [{ ...newVisit('v-1', 'p-1', new Date().toISOString()), cc: 'Vomiting for 2 days' }],
      attachments: [],
      audit: [],
    }),
  )

const openReview = async () => {
  await page.viewport(1280, 900)
  seed()
  await render(<App />)
  await new Promise((resolve) => setTimeout(resolve, 50))
  await page.getByRole('button', { name: 'Visits', exact: true }).click()
  await page.getByTestId('visit-row').click()
  await page.getByTestId('open-review').click()
  await expect.element(page.getByTestId('review-summary')).toBeVisible()
}

const reviewClosed = () => expect.poll(() => document.querySelector('[data-testid="review-summary"]')).toBeNull()

afterEach(() => {
  cleanup()
  localStorage.clear()
})

it('returns to the same encounter from Return to edit', async () => {
  await openReview()
  await page.getByTestId('review-back').click()
  await reviewClosed()
  await expect.element(page.getByTestId('encounter')).toBeVisible()
})

it('returns to the visits list from Close', async () => {
  await openReview()
  await page.getByTestId('review-close').click()
  await reviewClosed()
  await expect.element(page.getByTestId('new-visit')).toBeVisible()
  expect(document.querySelector('[data-testid="encounter"]')).toBeNull()
})
