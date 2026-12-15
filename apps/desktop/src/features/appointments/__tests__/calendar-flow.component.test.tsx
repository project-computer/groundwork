import "@/shared/styles/index.css"
import { afterEach, expect, it } from "vitest"
import { cleanup, render } from "vitest-browser-react"
import { page } from "vitest/browser"
import { App } from "@/app/App"
import { todayKey } from "@/shared/lib/format"
import { readDocument, seedDocument } from "@/test/document"

const TZ = "+07:00"
const HOUR_HEIGHT = 56

const slot = (time: string) => `${todayKey()}T${time}:00${TZ}`

const seed = (state: object) => seedDocument(state)

const savedAppointments = async () => {
  const document = await readDocument<{ appointments?: { startsAt: string; status: string }[] }>()
  return document?.appointments ?? []
}

const documentFor = (appointments: object[] = []) => ({
  clinic: { id: "c-1", name: "Calendar Clinic", timezone: "Asia/Bangkok", currency: "THB", setupComplete: true },
  owners: [
    { id: "o-1", name: "Kanya", phone: "0810000000", version: 1 },
    { id: "o-2", name: "Somchai", phone: "0820000000", version: 1 },
  ],
  patients: [
    { id: "p-1", ownerId: "o-1", mrn: "PT-2026-0001", name: "Moo Daeng", species: "Dog", breed: "", sex: "Male", birthDate: "2021-03-12", allergies: [], medicalAlerts: [], version: 1 },
    { id: "p-2", ownerId: "o-2", mrn: "PT-2026-0002", name: "Nong Som", species: "Cat", breed: "", sex: "Female", birthDate: "2022-01-04", allergies: [], medicalAlerts: [], version: 1 },
  ],
  appointments,
  visits: [],
  attachments: [],
  audit: [],
})

const renderAppointments = async (appointments: object[] = []) => {
  await seed(documentFor(appointments))
  await render(<App />)
  await new Promise((r) => setTimeout(r, 50))
  await page.getByRole("button", { name: "Appointments" }).click()
  await new Promise((r) => setTimeout(r, 50))
}

const tick = () => new Promise((r) => setTimeout(r, 20))

/** Pointer event as the browser would deliver it (React listens at the root). */
const firePointer = (target: Element, type: string, clientX: number, clientY: number) => {
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      composed: true,
      pointerId: 1,
      pointerType: "mouse",
      isPrimary: true,
      button: 0,
      buttons: type === "pointerup" ? 0 : 1,
      clientX,
      clientY,
    }),
  )
}

/** Y coordinate of a clock time inside the (scrolled) day column. */
const yFor = (column: HTMLElement, minutes: number) => {
  const rect = column.getBoundingClientRect()
  return rect.top + (minutes / 60) * HOUR_HEIGHT
}

afterEach(() => {
  cleanup()
  localStorage.clear()
})

it("clicking an empty slot opens quick create and books the appointment", async () => {
  await page.viewport(1280, 900)
  await renderAppointments()

  const column = document.querySelector<HTMLElement>("[data-day-iso]")!
  const x = column.getBoundingClientRect().left + 24
  firePointer(column, "pointerdown", x, yFor(column, 10 * 60))
  await tick()
  firePointer(column, "pointerup", x, yFor(column, 10 * 60))
  await tick()

  const dialog = page.getByRole("dialog", { name: "New appointment" })
  await expect.element(dialog).toBeVisible()
  await page.getByTestId("quick-create-save").click()

  await expect.poll(() => document.querySelector(".cal-popover")).toBeNull()
  await expect.poll(async () => (await savedAppointments()).length).toBe(1)
  expect((await savedAppointments())[0].startsAt).toBe(slot("10:00"))
})

it("dragging an appointment to another hour reschedules it", async () => {
  await page.viewport(1280, 900)
  await renderAppointments([
    { id: "a-1", patientId: "p-1", startsAt: slot("10:00"), durationMin: 30, reason: "Check-up", vetName: "", status: "booked", version: 1 },
  ])

  const column = document.querySelector<HTMLElement>("[data-day-iso]")!
  const block = document.querySelector<HTMLElement>('[data-appt-id="a-1"]')!
  const x = column.getBoundingClientRect().left + 30

  firePointer(block, "pointerdown", x, yFor(column, 10 * 60 + 5))
  await tick()
  firePointer(column, "pointermove", x, yFor(column, 12 * 60 + 5))
  await tick()
  firePointer(column, "pointerup", x, yFor(column, 12 * 60 + 5))
  await tick()

  await expect.poll(async () => (await savedAppointments())[0]?.startsAt).toBe(slot("12:00"))
})

it("clicking an appointment opens its details and the lifecycle actions run", async () => {
  await page.viewport(1280, 900)
  await renderAppointments([
    { id: "a-1", patientId: "p-1", startsAt: slot("10:00"), durationMin: 30, reason: "Check-up", vetName: "Dr. Pim", status: "booked", version: 1 },
  ])

  const block = document.querySelector<HTMLElement>('[data-appt-id="a-1"]')!
  const x = block.getBoundingClientRect().left + 10
  firePointer(block, "pointerdown", x, block.getBoundingClientRect().top + 5)
  await tick()
  firePointer(block, "pointerup", x, block.getBoundingClientRect().top + 5)
  await tick()

  const details = page.getByRole("dialog", { name: "Appointment details" })
  await expect.element(details).toBeVisible()
  await expect.element(details.getByText("Dr. Pim")).toBeVisible()

  await details.getByRole("button", { name: "Check in" }).click()
  await expect.poll(async () => (await savedAppointments())[0]?.status).toBe("checked_in")
  await expect.element(details.getByRole("button", { name: "Start visit" })).toBeVisible()
})

const openDetails = async (apptId: string) => {
  const block = document.querySelector<HTMLElement>(`[data-appt-id="${apptId}"]`)!
  const x = block.getBoundingClientRect().left + 10
  firePointer(block, "pointerdown", x, block.getBoundingClientRect().top + 5)
  await tick()
  firePointer(block, "pointerup", x, block.getBoundingClientRect().top + 5)
  await tick()
  return page.getByRole("dialog", { name: "Appointment details" })
}

it("a checked-in appointment offers reschedule, no-show and cancel (BUG-15)", async () => {
  await page.viewport(1280, 900)
  await renderAppointments([
    { id: "a-1", patientId: "p-1", startsAt: slot("10:00"), durationMin: 30, reason: "Check-up", vetName: "Dr. Pim", status: "checked_in", version: 1 },
  ])

  const details = await openDetails("a-1")
  await expect.element(details).toBeVisible()
  await expect.element(details.getByRole("button", { name: "Start visit" })).toBeVisible()
  await expect.element(details.getByRole("button", { name: /Reschedule/ })).toBeVisible()
  await expect.element(details.getByRole("button", { name: /No-show/ })).toBeVisible()
  await expect.element(details.getByRole("button", { name: "Cancel", exact: true })).toBeVisible()
})

it("an in-consult appointment offers cancel but not reschedule or no-show (BUG-15)", async () => {
  await page.viewport(1280, 900)
  await renderAppointments([
    { id: "a-1", patientId: "p-1", startsAt: slot("10:00"), durationMin: 30, reason: "Check-up", vetName: "Dr. Pim", status: "in_consult", version: 1 },
  ])

  const details = await openDetails("a-1")
  await expect.element(details).toBeVisible()
  await expect.element(details.getByRole("button", { name: "Cancel", exact: true })).toBeVisible()
  expect(details.element().textContent).not.toContain("Reschedule")
  expect(details.element().textContent).not.toContain("No-show")
})

it("the waiting queue offers the same exits for a checked-in patient (BUG-15)", async () => {
  await page.viewport(1280, 900)
  await renderAppointments([
    { id: "a-1", patientId: "p-1", startsAt: slot("10:00"), durationMin: 30, reason: "Check-up", vetName: "", status: "checked_in", version: 1 },
  ])

  const queue = document.querySelector(".appointment-list")
  expect(queue?.textContent).toContain("Moo Daeng")
  await page.getByRole("button", { name: "Reschedule" }).click()
  // The reschedule dialog opens for this appointment.
  await expect.element(page.getByRole("dialog", { name: /Reschedule/ })).toBeVisible()
  await page.getByRole("button", { name: "Close dialog" }).click()
  await expect.poll(() => document.querySelector('[role="dialog"]')).toBeNull()

  await page.getByRole("button", { name: "Cancel", exact: true }).click()
  await page.getByTestId("waiting-confirm-end").click()
  await expect.poll(async () => (await savedAppointments())[0]?.status).toBe("cancelled")
})

it("the month view lists day chips and collapses the overflow into a popover", async () => {
  await page.viewport(1280, 900)
  await renderAppointments([
    { id: "a-1", patientId: "p-1", startsAt: slot("09:00"), durationMin: 30, reason: "First", vetName: "", status: "booked", version: 1 },
    { id: "a-2", patientId: "p-2", startsAt: slot("10:00"), durationMin: 30, reason: "Second", vetName: "", status: "booked", version: 1 },
    { id: "a-3", patientId: "p-1", startsAt: slot("11:00"), durationMin: 30, reason: "Third", vetName: "", status: "booked", version: 1 },
  ])

  await page.getByRole("button", { name: "Month" }).click()
  await new Promise((r) => setTimeout(r, 50))

  expect(document.querySelectorAll(".month-event").length).toBe(2)
  await page.getByRole("button", { name: /More appointments/ }).click()
  await expect.poll(() => document.querySelectorAll(".month-more-list .month-event").length).toBe(3)
})
