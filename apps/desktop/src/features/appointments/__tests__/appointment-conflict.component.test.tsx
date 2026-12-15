import "@/shared/styles/index.css"
import { afterEach, expect, it } from "vitest"
import { cleanup, render } from "vitest-browser-react"
import { page } from "vitest/browser"
import { App } from "@/app/App"
import { formatClinicTime, todayKey } from "@/shared/lib/format"
import { readDocument, seedDocument as persistDocument } from "@/test/document"

const TZ = "+07:00"

/** Today at the given local slot time in the clinic offset — the same
 * convention the booking dialog uses when it drafts a slot. */
const slot = (time: string) => `${todayKey()}T${time}:00${TZ}`

const seed = (state: object) => persistDocument(state)

const savedAppointments = async () => {
  const document = await readDocument<{ appointments?: unknown[] }>()
  return document?.appointments ?? []
}

const warningText = () => document.querySelector('[role="alert"]')?.textContent ?? ""
const saveButton = () => document.querySelector<HTMLButtonElement>('[data-testid="save-appointment"]')

const documentFor = (appointments: object[]) => ({
  clinic: { id: "c-1", name: "Calendar Clinic", timezone: "Asia/Bangkok", currency: "THB", setupComplete: true },
  owners: [{ id: "o-1", name: "Kanya", phone: "0810000000", version: 1 }],
  patients: [{ id: "p-1", ownerId: "o-1", mrn: "PT-2026-0001", name: "Moo Daeng", species: "Dog", breed: "", sex: "Male", birthDate: "2021-03-12", allergies: [], medicalAlerts: [], version: 1 }],
  appointments,
  visits: [],
  attachments: [],
  audit: [],
})

/** Dr. Pim already has a checked-in patient at 10:00–10:20 today. */
const seedDocument = () =>
  documentFor([
    { id: "a-1", patientId: "p-1", startsAt: slot("10:00"), durationMin: 20, reason: "Follow-up injection", vetName: "Dr. Pim", status: "checked_in", version: 1 },
  ])

const renderApp = async () => {
  await render(<App />)
  await new Promise((r) => setTimeout(r, 50))
}

afterEach(() => {
  cleanup()
  localStorage.clear()
})

it("warns before double-booking a vet and saves once acknowledged", async () => {
  await page.viewport(1280, 900)
  await seed(seedDocument())
  await renderApp()
  await page.getByRole("button", { name: "Appointments" }).click()

  await page.getByRole("button", { name: "Book appointment" }).click()
  await page.getByLabelText("Veterinarian (optional)").fill("Dr. Pim")

  await expect.poll(warningText).toContain(`already booked at ${formatClinicTime(slot("10:00"))}`)
  await expect.poll(warningText).toContain("Moo Daeng")

  // Saving is refused while the clash stands: the dialog explains and stays open.
  saveButton()?.click()
  await expect.poll(() => document.querySelector("#booking-error")?.textContent ?? "").toContain("already booked")
  expect((await savedAppointments()).length, "nothing is written before the clash is acknowledged").toBe(1)

  await page.getByLabelText(/Book anyway/).click()
  saveButton()?.click()

  await expect.poll(() => document.querySelector(".modal")).toBeNull()
  await expect.poll(async () => (await savedAppointments()).length).toBe(2)
})

it("books without a warning when the slot is free", async () => {
  await page.viewport(1280, 900)
  await seed(seedDocument())
  await renderApp()
  await page.getByRole("button", { name: "Appointments" }).click()

  await page.getByRole("button", { name: "Book appointment" }).click()
  await page.getByLabelText("Veterinarian (optional)").fill("Dr. Pim")
  await page.getByLabelText("Time").fill("11:00")

  await expect.poll(() => document.querySelector('[role="alert"]')).toBeNull()
  const save = saveButton()
  expect(save?.disabled).toBe(false)
  save?.click()

  await expect.poll(() => document.querySelector(".modal")).toBeNull()
  await expect.poll(async () => (await savedAppointments()).length).toBe(2)
})

it("unassigned slots never conflict", async () => {
  await page.viewport(1280, 900)
  await seed(seedDocument())
  await renderApp()
  await page.getByRole("button", { name: "Appointments" }).click()

  await page.getByRole("button", { name: "Book appointment" }).click()

  await expect.poll(() => saveButton()?.disabled).toBe(false)
  await expect.poll(warningText).toBe("")
})
