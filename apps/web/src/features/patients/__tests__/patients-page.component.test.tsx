import '@/shared/styles/index.css'
import { afterEach, expect, it } from 'vitest'
import { cleanup, render } from 'vitest-browser-react'
import { page } from 'vitest/browser'
import { App } from '@/app/App'
import { newVisit } from '@/shared/domain/types'
import { todayKey } from '@/shared/lib/format'

const STORAGE_KEY = 'vetcare:state:v1'

const visit = (id: string, daysAgo: number, cc: string) => ({
  ...newVisit(id, 'p-1', new Date(Date.now() - daysAgo * 86_400_000).toISOString()),
  cc,
})

const seed = () =>
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      clinic: { id: 'c-1', name: 'Consistency Clinic', timezone: 'Asia/Bangkok', currency: 'THB', setupComplete: true },
      owners: [
        { id: 'o-1', name: 'Kanya', phone: '0810000000', version: 1 },
        { id: 'o-2', name: 'Somchai', phone: '0820000000', version: 1 },
      ],
      patients: [
        { id: 'p-1', ownerId: 'o-1', mrn: 'PT-2026-0001', name: 'Moo Daeng', species: 'Dog', breed: 'Thai Ridgeback', sex: 'Male', birthDate: '2021-03-12', microchip: '900123000456789', allergies: ['Dust'], medicalAlerts: [], version: 1 },
        { id: 'p-2', ownerId: 'o-2', mrn: 'PT-2026-0002', name: 'Nong Som', species: 'Cat', breed: '', sex: 'Female', birthDate: '2022-01-04', allergies: [], medicalAlerts: [], version: 1 },
      ],
      appointments: [
        { id: 'a-1', patientId: 'p-1', startsAt: `${todayKey()}T10:00:00+07:00`, durationMin: 30, reason: 'Check-up', vetName: 'Dr. Pim', status: 'booked', version: 1 },
      ],
      visits: [visit('v-1', 2, 'Seizure follow-up'), visit('v-2', 30, 'Itchy skin'), visit('v-3', 60, 'Limping'), visit('v-4', 90, 'Annual check-up')],
      attachments: [],
      audit: [],
    }),
  )

const openPatients = async () => {
  await page.viewport(1280, 900)
  seed()
  await render(<App />)
  await new Promise((resolve) => setTimeout(resolve, 50))
  await page.getByRole('button', { name: 'Patients', exact: true }).click()
  await new Promise((resolve) => setTimeout(resolve, 50))
}

const patientRows = () => document.querySelectorAll('[data-testid="patient-row"]')

afterEach(() => {
  cleanup()
  localStorage.clear()
})

it('summarises the registry and badges today\'s appointments in the nav', async () => {
  await openPatients()

  const chips = document.querySelector('.stat-chips')?.textContent ?? ''
  expect(chips).toContain('2 patients')
  expect(chips).toContain('owners')
  expect(chips).toContain('with medical alerts')
  expect(document.querySelector('.nav-item em')?.textContent).toBe('1')
})

it('filters the registry and shows the shared empty state when nothing matches', async () => {
  await openPatients()

  await page.getByTestId('patient-search').fill('Nong')
  await expect.poll(() => patientRows().length).toBe(1)
  expect(document.querySelector('.stat-chips')?.textContent).toContain('1matching')

  await page.getByTestId('patient-search').fill('zzz')
  await expect.poll(() => patientRows().length).toBe(0)
  expect(document.querySelector('.empty-state-card')?.textContent).toContain('No patient matches')
})

it('filters by microchip and opens the patient immediately when the full chip is scanned', async () => {
  await openPatients()

  await page.getByTestId('patient-search').fill('900123')
  await expect.poll(() => patientRows().length).toBe(1)
  expect(patientRows()[0]?.textContent).toContain('Moo Daeng')

  await page.getByTestId('patient-search').fill('900123000456789')
  await expect.poll(() => document.querySelector('[data-testid="profile-name"]')?.textContent).toBe('Moo Daeng')
})

it('clears the search and filters from the empty state', async () => {
  await openPatients()

  await page.getByTestId('patient-search').fill('zzz')
  await expect.poll(() => patientRows().length).toBe(0)
  await page.getByTestId('clear-filters').click()

  await expect.poll(() => patientRows().length).toBe(2)
  expect(document.querySelector('.stat-chips')?.textContent).not.toContain('matching')
})

it('marks patients with allergies or medical alerts in the registry', async () => {
  await openPatients()

  const marked = [...patientRows()].filter((row) => row.querySelector('.cell-alert'))
  expect(marked.length).toBe(1)
  expect(marked[0]?.textContent).toContain('Moo Daeng')
  expect(marked[0]?.querySelector('.cell-alert')?.textContent).toContain('1 alert')
})

it('opens the profile with its identity header', async () => {
  await openPatients()

  await page.getByTestId('patient-row').first().click()
  await expect.poll(() => document.querySelector('[data-testid="profile-name"]')?.textContent).toBe('Moo Daeng')
  expect(document.querySelector('.profile-avatar')?.textContent).toBe('MD')
})

it('opens the full visit history from the recent visits panel', async () => {
  await openPatients()

  await page.getByTestId('patient-row').filter({ hasText: 'Moo Daeng' }).click()
  await expect.poll(() => document.querySelectorAll('.visit-list .visit-row').length).toBe(3)

  await page.getByRole('button', { name: 'View all' }).click()
  await expect.poll(() => document.querySelectorAll('[data-testid="history-row"]').length).toBe(4)
  expect(document.querySelector('[data-testid="tab-history"]')?.getAttribute('aria-pressed')).toBe('true')
})

it('confirms a clinic profile save next to the action that saved it', async () => {
  await openPatients()
  await page.getByRole('button', { name: 'Settings', exact: true }).click()

  await page.getByTestId('save-clinic').click()
  await expect.poll(() => document.querySelector('.data-actions')?.textContent ?? '').toContain('Clinic profile saved.')
})
