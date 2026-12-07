import "@/shared/styles/index.css"
import { afterEach, expect, it } from "vitest"
import { cleanup, render } from "vitest-browser-react"
import { page } from "vitest/browser"
import { App } from "@/app/App"
import { todayKey } from "@/shared/lib/format"

const STORAGE_KEY = "vetcare:state:v1"

const seed = () =>
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      clinic: { id: "c-1", name: "Consistency Clinic", timezone: "Asia/Bangkok", currency: "THB", setupComplete: true },
      owners: [
        { id: "o-1", name: "Kanya", phone: "0810000000", version: 1 },
        { id: "o-2", name: "Somchai", phone: "0820000000", version: 1 },
      ],
      patients: [
        { id: "p-1", ownerId: "o-1", mrn: "PT-2026-0001", name: "Moo Daeng", species: "Dog", breed: "Thai Ridgeback", sex: "Male", birthDate: "2021-03-12", allergies: ["Dust"], medicalAlerts: [], version: 1 },
        { id: "p-2", ownerId: "o-2", mrn: "PT-2026-0002", name: "Nong Som", species: "Cat", breed: "", sex: "Female", birthDate: "2022-01-04", allergies: [], medicalAlerts: [], version: 1 },
      ],
      appointments: [
        { id: "a-1", patientId: "p-1", startsAt: `${todayKey()}T10:00:00+07:00`, durationMin: 30, reason: "Check-up", vetName: "Dr. Pim", status: "booked", version: 1 },
      ],
      visits: [],
      attachments: [],
      audit: [],
    }),
  )

const openPatients = async () => {
  await page.viewport(1280, 900)
  seed()
  await render(<App />)
  await new Promise((resolve) => setTimeout(resolve, 50))
  await page.getByRole("button", { name: "Patients", exact: true }).click()
  await new Promise((resolve) => setTimeout(resolve, 50))
}

const patientRows = () => document.querySelectorAll('[data-testid="patient-row"]')

afterEach(() => {
  cleanup()
  localStorage.clear()
})

it("summarises the registry and badges today's appointments in the nav", async () => {
  await openPatients()

  const chips = document.querySelector(".stat-chips")?.textContent ?? ""
  expect(chips).toContain("2 patients")
  expect(chips).toContain("owners")
  expect(chips).toContain("with medical alerts")
  expect(document.querySelector(".nav-item em")?.textContent).toBe("1")
})

it("filters the registry and shows the shared empty state when nothing matches", async () => {
  await openPatients()

  await page.getByTestId("patient-search").fill("Nong")
  await expect.poll(() => patientRows().length).toBe(1)

  await page.getByTestId("patient-search").fill("zzz")
  await expect.poll(() => patientRows().length).toBe(0)
  expect(document.querySelector(".empty-state-card")?.textContent).toContain("No patient matches")
})

it("opens the profile with its identity header", async () => {
  await openPatients()

  await page.getByTestId("patient-row").first().click()
  await expect.poll(() => document.querySelector('[data-testid="profile-name"]')?.textContent).toBe("Moo Daeng")
  expect(document.querySelector(".profile-avatar")?.textContent).toBe("MD")
})

it("confirms a clinic profile save next to the action that saved it", async () => {
  await openPatients()
  await page.getByRole("button", { name: "Settings", exact: true }).click()

  await page.getByTestId("save-clinic").click()
  await expect.poll(() => document.querySelector(".data-actions")?.textContent ?? "").toContain("Clinic profile saved.")
})
