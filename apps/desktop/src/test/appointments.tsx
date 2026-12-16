import { cleanup, render } from 'vitest-browser-react'
import { App } from '@/app/App'
import { todayKey } from '@/shared/lib/format'
import { readDocument, seedDocument } from './document'

/** Shared harness for the appointment/calendar component tests. */

/** Today at the given local slot time in the clinic offset (+07:00). */
export const clinicSlot = (time: string): string => `${todayKey()}T${time}:00+07:00`

export const savedAppointments = async (): Promise<{ startsAt: string; status: string }[]> => {
  const document = await readDocument<{ appointments?: { startsAt: string; status: string }[] }>()
  return document?.appointments ?? []
}

/** Seeded clinic document ("Calendar Clinic"); second owner/patient on request. */
export const calendarDocument = (appointments: object[] = [], withSecondPatient = false) => ({
  clinic: { id: 'c-1', name: 'Calendar Clinic', timezone: 'Asia/Bangkok', currency: 'THB', setupComplete: true },
  owners: [
    { id: 'o-1', name: 'Kanya', phone: '0810000000', version: 1 },
    ...(withSecondPatient ? [{ id: 'o-2', name: 'Somchai', phone: '0820000000', version: 1 }] : []),
  ],
  patients: [
    { id: 'p-1', ownerId: 'o-1', mrn: 'PT-2026-0001', name: 'Moo Daeng', species: 'Dog', breed: '', sex: 'Male', birthDate: '2021-03-12', allergies: [], medicalAlerts: [], version: 1 },
    ...(withSecondPatient
      ? [{ id: 'p-2', ownerId: 'o-2', mrn: 'PT-2026-0002', name: 'Nong Som', species: 'Cat', breed: '', sex: 'Female', birthDate: '2022-01-04', allergies: [], medicalAlerts: [], version: 1 }]
      : []),
  ],
  appointments,
  visits: [],
  attachments: [],
  audit: [],
})

/** Seeds the document, renders the real app and waits a beat for boot. */
export const bootSeededApp = async (document: unknown): Promise<void> => {
  await seedDocument(document)
  await render(<App />)
  await new Promise((resolve) => setTimeout(resolve, 50))
}

export const cleanupClinicTest = (): void => {
  cleanup()
  localStorage.clear()
}
