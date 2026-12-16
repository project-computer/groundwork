import "@/shared/styles/index.css"
import { afterEach, expect, it } from "vitest"
import { page } from "vitest/browser"
import { formatClinicTime } from "@/shared/lib/format"
import { bootSeededApp, calendarDocument as documentFor, cleanupClinicTest, clinicSlot as slot, savedAppointments } from "@/test/appointments"

const warningText = () => document.querySelector('[role="alert"]')?.textContent ?? ""
const saveButton = () => document.querySelector<HTMLButtonElement>('[data-testid="save-appointment"]')

/** Dr. Pim already has a checked-in patient at 10:00–10:20 today. */
const seedDocument = () =>
  documentFor([
    { id: "a-1", patientId: "p-1", startsAt: slot("10:00"), durationMin: 20, reason: "Follow-up injection", vetName: "Dr. Pim", status: "checked_in", version: 1 },
  ])

afterEach(cleanupClinicTest)

it("warns before double-booking a vet and saves once acknowledged", async () => {
  await page.viewport(1280, 900)
  await bootSeededApp(seedDocument())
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
  await bootSeededApp(seedDocument())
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
  await bootSeededApp(seedDocument())
  await page.getByRole("button", { name: "Appointments" }).click()

  await page.getByRole("button", { name: "Book appointment" }).click()

  await expect.poll(() => saveButton()?.disabled).toBe(false)
  await expect.poll(warningText).toBe("")
})
