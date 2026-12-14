import { expect, test } from '@playwright/test'

// Page tests are intentionally minimal: they cover shell-level wiring only
// (first run, app boots, nav mounts the right view). View behavior — forms,
// tables, search, mutations — is covered by component tests (vitest browser).

// The app is a single page with state-driven views (no router). Navigate by
// clicking the sidebar nav buttons. No imports from src/ here: the dev
// server serves the compiled app, and src/ modules carry build-time macros.

const pad = (n: number) => String(n).padStart(2, '0')

const today = (() => {
  const now = new Date()
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
})()

const documentFor = (appointments: object[] = []) => ({
  clinic: { id: 'clinic-e2e', name: 'Reloaded Clinic', timezone: 'Asia/Bangkok', currency: 'THB', setupComplete: true },
  owners: [{ id: 'o-1', name: 'Kanya', phone: '0810000000', version: 1 }],
  patients: [{ id: 'p-1', ownerId: 'o-1', mrn: 'PT-2026-0001', name: 'Moo Daeng', species: 'Dog', breed: 'Thai Ridgeback', sex: 'Male', birthDate: '2021-03-12', allergies: [], medicalAlerts: [], version: 1 }],
  appointments,
  visits: [],
  attachments: [],
  audit: [],
})

test('first run names the clinic, then the workspace opens', async ({ page }) => {
  await page.goto('/')
  await page.getByTestId('onboarding-start').click() // empty name → validation keeps us here
  await page.getByLabel('Clinic name').fill('E2E Animal Clinic')
  await page.getByTestId('onboarding-start').click()
  await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeVisible()
  await expect(page.getByText('E2E Animal Clinic').first()).toBeVisible()
  // The identity survives a reload through the local store — but only once
  // the save indicator reports the write landed (drafts are recoverable).
  await expect(page.getByText(/Saved \d\d:\d\d/)).toBeVisible()
  await page.reload()
  await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeVisible()
  await expect(page.getByText('E2E Animal Clinic').first()).toBeVisible()
})

test('a persisted clinic document loads and survives a reload', async ({ page }) => {
  await page.addInitScript((state) => {
    window.localStorage.setItem('vetcare:state:v1', JSON.stringify(state))
  }, documentFor())
  await page.goto('/')

  // No first run — the stored clinic is shown immediately.
  await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeVisible()
  await expect(page.getByText('Reloaded Clinic').first()).toBeVisible()

  await page.reload()
  await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeVisible()
})

test('nav mounts each view', async ({ page }) => {
  await page.addInitScript((state) => {
    window.localStorage.setItem('vetcare:state:v1', JSON.stringify(state))
  }, documentFor([{ id: 'a-1', patientId: 'p-1', startsAt: `${today}T10:00:00+07:00`, durationMin: 30, reason: 'Check-up', vetName: 'Dr. Pim', status: 'booked', version: 1 }]))
  await page.goto('/')
  const nav = page.getByRole('navigation', { name: 'Main navigation' })

  await nav.getByRole('button', { name: 'Patients' }).click()
  await expect(page.getByRole('heading', { name: 'Patients', exact: true })).toBeVisible()
  await expect(page.getByTestId('patient-search')).toBeVisible()

  await nav.getByRole('button', { name: 'Visits', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Visits', exact: true })).toBeVisible()

  await nav.getByRole('button', { name: 'Appointments', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Appointments & queue' })).toBeVisible()
  await expect(page.getByText('Book appointment')).toBeVisible()

  await nav.getByRole('button', { name: 'Settings', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible()
})

test('patient profile opens from search and holds the three tabs', async ({ page }) => {
  await page.addInitScript((state) => {
    window.localStorage.setItem('vetcare:state:v1', JSON.stringify(state))
  }, documentFor())
  await page.goto('/')

  await page.getByTestId('patient-search').fill('Moo')
  await page.getByTestId('patient-row').first().click()

  await expect(page.getByTestId('profile-name')).toHaveText('Moo Daeng')
  await expect(page.getByTestId('start-visit')).toBeVisible()
  for (const tab of ['Overview', 'Visit history', 'Documents & photos']) {
    // Sequential on purpose — each assertion targets the same rendered page.
    // oxlint-disable-next-line no-await-in-loop
    await expect(page.getByRole('button', { name: tab })).toBeVisible()
  }
})

test('ships an installable web app manifest', async ({ page, request }) => {
  await page.goto('/')
  // A manifest link has no accessible role, so this one reads the head directly.
  const href = await page.evaluate(() =>
    document.querySelector('link[rel="manifest"]')?.getAttribute('href'),
  )
  expect(href).toBe('/manifest.webmanifest')

  const response = await request.get('/manifest.webmanifest')
  expect(response.ok()).toBe(true)
  const manifest = (await response.json()) as { name: string; icons: unknown[] }
  expect(manifest.name).toBe('VetCare — Clinic workspace')
  expect(manifest.icons.length).toBeGreaterThan(0)
})
