import "@/shared/styles/index.css"
import { afterEach, expect, it } from "vitest"
import { cleanup, render } from "vitest-browser-react"
import { page } from "vitest/browser"
import { App } from "@/app/App"
import { newVisit } from "@/shared/domain/types"
import { todayKey } from "@/shared/lib/format"

const STORAGE_KEY = "vetcare:state:v1"
const TZ = "+07:00"

const daysAgo = (days: number, hour = 10) => {
  const date = new Date()
  date.setDate(date.getDate() - days)
  date.setHours(hour, 0, 0, 0)
  return date.toISOString()
}

const tomorrowKey = () => {
  const date = new Date()
  date.setDate(date.getDate() + 1)
  return todayKey(date)
}

const visit = (id: string, patientId: string, daysBack: number, cc: string, followUpDate?: string) => ({
  ...newVisit(id, patientId, daysAgo(daysBack)),
  cc,
  plan: { text: "", followUpDate },
})

const seed = () =>
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      clinic: { id: "c-1", name: "Visits Clinic", timezone: "Asia/Bangkok", currency: "THB", setupComplete: true },
      owners: [
        { id: "o-1", name: "Kanya", phone: "0810000000", version: 1 },
        { id: "o-2", name: "Somchai", phone: "0820000000", version: 1 },
      ],
      patients: [
        { id: "p-1", ownerId: "o-1", mrn: "PT-2026-0001", name: "Moo Daeng", species: "Dog", breed: "", sex: "Male", birthDate: "2021-03-12", allergies: [], medicalAlerts: [], version: 1 },
        { id: "p-2", ownerId: "o-2", mrn: "PT-2026-0002", name: "Nong Som", species: "Cat", breed: "", sex: "Female", birthDate: "2022-01-04", allergies: [], medicalAlerts: [], version: 1 },
      ],
      appointments: [
        { id: "a-1", patientId: "p-1", startsAt: `${todayKey()}T10:00:00${TZ}`, durationMin: 30, reason: "Check-up", vetName: "Dr. Pim", status: "in_consult", version: 1 },
      ],
      visits: [
        { ...visit("v-1", "p-1", 0, "Vomiting for 2 days"), appointmentId: "a-1" },
        visit("v-2", "p-2", 1, "Skin rash"),
        visit("v-3", "p-1", 10, "Annual check", tomorrowKey()),
      ],
      attachments: [],
      audit: [],
    }),
  )

const openVisits = async () => {
  await page.viewport(1280, 900)
  seed()
  await render(<App />)
  await new Promise((resolve) => setTimeout(resolve, 50))
  await page.getByRole("button", { name: "Visits", exact: true }).click()
  await new Promise((resolve) => setTimeout(resolve, 50))
}

const rows = () => document.querySelectorAll('[data-testid="visit-row"]')

afterEach(() => {
  cleanup()
  localStorage.clear()
})

it("lists visits grouped by day with the patient, complaint and vet", async () => {
  await openVisits()

  expect(rows().length).toBe(3)
  expect(document.querySelector(".visit-day-head h3")?.textContent).toContain("Today")
  // The visit linked to an appointment shows that vet.
  expect(document.querySelector(".visit-agenda-title")?.textContent).toContain("Dr. Pim")
})

it("filters the agenda by search and by period", async () => {
  await openVisits()

  await page.getByLabelText("Search visits").fill("Nong Som")
  await expect.poll(() => rows().length).toBe(1)

  await page.getByLabelText("Search visits").fill("")
  await page.getByRole("button", { name: "Follow-ups" }).click()
  await expect.poll(() => rows().length).toBe(1)
  expect(document.querySelector(".visit-agenda-cc")?.textContent).toContain("Annual check")
})

it("opens the encounter from a row with every section indexed", async () => {
  await openVisits()

  await page.getByTestId("visit-row").first().click()
  await expect.poll(() => document.querySelector('[data-testid="encounter"]')).not.toBeNull()

  // One index entry per section, and the section with content is marked.
  expect(document.querySelectorAll(".section-nav a").length).toBe(8)
  expect(document.querySelectorAll(".encounter-section[data-done]").length).toBe(1)
})
