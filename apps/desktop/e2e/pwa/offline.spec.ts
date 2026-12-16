import { expect, test } from '@playwright/test'

const document = {
  clinic: {
    id: 'clinic-pwa',
    name: 'Offline Clinic',
    timezone: 'Asia/Bangkok',
    currency: 'THB',
    setupComplete: true,
  },
  owners: [],
  patients: [],
  appointments: [],
  visits: [],
  attachments: [],
  audit: [],
}

test('reopens the app with no network after the first visit', async ({ page, context }) => {
  await page.addInitScript((state) => {
    window.localStorage.setItem('vetcare:state:v1', JSON.stringify(state))
  }, document)

  await page.goto('/')
  const nav = page.getByRole('navigation', { name: 'Main navigation' })
  await expect(nav).toBeVisible()

  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null)

  await context.setOffline(true)
  await page.reload()

  await expect(nav).toBeVisible()
  await expect(page.getByText('Offline Clinic').first()).toBeVisible()

  await context.setOffline(false)
})
