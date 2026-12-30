import { StrictMode, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { App } from '../App'
import { createEmptyClinicState, type ClinicState } from '@/shared/domain/types'

/**
 * Regression: reducers generate ids/timestamps. The provider must commit the
 * exact reducer result it stages into the outbox; otherwise React (or the
 * eager dispatch) runs the reducer a second time, the local document gets one
 * visit id while the outbox/server gets another, and sync pulls create an
 * orphan duplicate visit.
 */

let container: HTMLDivElement
let root: Root

const flush = () => act(async () => {})

const findButton = (label: string): HTMLButtonElement => {
  const button = [...document.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent ?? '').includes(label))
  if (!button) throw new Error(`button not found: ${label}`)
  return button as HTMLButtonElement
}

const click = (element: Element) => {
  act(() => {
    element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
  })
}

/** Today at the given local hour, so the appointment is always on "today". */
const todayAt = (hour: number): string => {
  const now = new Date()
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(hour)}:00:00`
}

const seededState = (): ClinicState => {
  const state = createEmptyClinicState()
  state.clinic = { ...state.clinic, id: 'c-1', name: 'Consistency Clinic', setupComplete: true }
  state.owners = [{ id: 'o-1', name: 'Somchai', phone: '0812345678', version: 1 }]
  state.patients = [
    {
      id: 'p-1',
      ownerId: 'o-1',
      mrn: 'PT-2026-0001',
      name: 'Mali',
      species: 'Dog',
      breed: 'Golden Retriever',
      sex: 'Female',
      birthDate: '',
      allergies: [],
      medicalAlerts: [],
      version: 1,
    },
  ]
  state.appointments = [
    {
      id: 'a-1',
      patientId: 'p-1',
      startsAt: todayAt(10),
      durationMin: 30,
      reason: 'Second opinion',
      vetName: 'Dr. Pim Chaiyasit',
      status: 'checked_in',
      version: 1,
    },
  ]
  return state
}

beforeEach(async () => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  window.localStorage.clear()
  // jsdom has no IndexedDB; persistence falls back to the legacy localStorage key.
  window.localStorage.setItem('vetcare:state:v1', JSON.stringify(seededState()))
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  window.localStorage.clear()
})

describe('store consistency', () => {
  it('stages the same visit id that is persisted when starting from an appointment', async () => {
    await act(async () => {
      root.render(
        <StrictMode>
          <App />
        </StrictMode>,
      )
    })
    await flush()
    await flush()

    click(findButton('Appointments'))
    await flush()
    click(findButton('Mali at 10:00'))
    await flush()
    click(findButton('Start visit'))
    await flush()

    // Let the debounced document save land.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 600))
    })

    const saved = JSON.parse(window.localStorage.getItem('vetcare:state:v1') ?? 'null') as ClinicState | null
    expect(saved?.visits).toHaveLength(1)
    const visit = saved!.visits[0]
    expect(visit.appointmentId).toBe('a-1')

    const staged = JSON.parse(window.localStorage.getItem('vetcare:sync:outbox:v1') ?? '[]') as {
      entity_type: string
      entity_id: string
    }[]
    const stagedVisits = staged.filter((row) => row.entity_type === 'visit')
    expect(stagedVisits).toHaveLength(1)
    expect(stagedVisits[0].entity_id).toBe(visit.id)
    expect(saved?.appointments[0].status).toBe('in_consult')
  })
})
