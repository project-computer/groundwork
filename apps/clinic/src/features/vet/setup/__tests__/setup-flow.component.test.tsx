import { beforeEach, expect, it } from 'vitest'
import { render } from 'vitest-browser-react'
import { App } from '@/app/App'
import { createEmptyClinicState } from '@/lib/vet/seed'

const STORAGE_KEY = 'clinicbook:state:v1'

// The document is restored asynchronously after mount, so assertions that span
// that transition poll the DOM instead of a locator created before it exists.
const bodyText = () => document.body.innerText

beforeEach(() => {
  window.localStorage.clear()
  // A production build starts from the unconfigured document (issue 0006);
  // tests run with DEV on, so the demo seed would otherwise win.
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(createEmptyClinicState()))
})

it('runs first-run setup once and lands in the clinic shell', async () => {
  const screen = await render(<App />)

  await expect.poll(bodyText).toContain('Set up your clinic')

  await screen.getByLabelText('Clinic name').fill('Baan Sathorn Animal Clinic')
  await screen.getByLabelText('Administrator name').fill('Dr. Mai')
  await screen.getByLabelText('Username').fill('mai')
  await screen.getByLabelText(/PIN \(4/).fill('2468')
  await screen.getByLabelText('Confirm PIN').fill('2468')
  await screen.getByRole('button', { name: 'Create clinic' }).click()

  await expect.poll(bodyText).not.toContain('Set up your clinic')
  await expect.element(screen.getByRole('button', { name: /Dashboard/ })).toBeVisible()
  await expect.poll(bodyText).toContain('Baan Sathorn Animal Clinic')

  // Production documents start locked again after signing out (issue 0005).
  await screen.getByRole('button', { name: 'Sign out and lock' }).click()
  await expect.poll(bodyText).toContain('Clinic locked')

  await screen.getByLabelText(/PIN for Dr\. Mai/).fill('2468')
  await screen.getByRole('button', { name: 'Unlock' }).click()
  await expect.poll(bodyText).not.toContain('Clinic locked')
})
