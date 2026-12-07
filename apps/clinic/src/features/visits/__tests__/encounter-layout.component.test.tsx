import "@/shared/styles/index.css"
import { afterEach, expect, it } from "vitest"
import { cleanup, render } from "vitest-browser-react"
import { page } from "vitest/browser"
import { App } from "@/app/App"
import { newVisit } from "@/shared/domain/types"

/**
 * The encounter page carries the A/B layout choice (boxed panels vs. one
 * inline sheet). Both render the same editable visit, and the preference is
 * a per-device setting outside the clinic document.
 */

const STORAGE_KEY = "vetcare:state:v1"
const LAYOUT_KEY = "vetcare:encounter-layout:v1"

const seededVisit = () => ({ ...newVisit("v-1", "p-1", new Date().toISOString()), cc: "Vomiting for 2 days" })

const seed = () =>
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      clinic: { id: "c-1", name: "Layout Clinic", timezone: "Asia/Bangkok", currency: "THB", setupComplete: true },
      owners: [{ id: "o-1", name: "Kanya", phone: "0810000000", version: 1 }],
      patients: [{ id: "p-1", ownerId: "o-1", mrn: "PT-2026-0001", name: "Moo Daeng", species: "Dog", breed: "", sex: "Male", birthDate: "2021-03-12", allergies: [], medicalAlerts: [], version: 1 }],
      appointments: [],
      visits: [seededVisit()],
      attachments: [],
      audit: [],
    }),
  )

const savedCc = () => {
  const raw = localStorage.getItem(STORAGE_KEY)
  return raw ? (JSON.parse(raw).visits[0]?.cc as string) : undefined
}

const encounter = () => document.querySelector('[data-testid="encounter"]')

const openEncounter = async () => {
  await render(<App />)
  await new Promise((r) => setTimeout(r, 50))
  await page.getByRole("button", { name: "Visits", exact: true }).click()
  await page.getByTestId("visit-row").click()
}

afterEach(() => {
  cleanup()
  localStorage.clear()
})

it("switches the real encounter between the boxed and sheet layouts", async () => {
  await page.viewport(1280, 900)
  seed()
  await openEncounter()

  expect(encounter()?.getAttribute("data-layout")).toBe("boxed")
  expect(document.querySelector(".encounter-stack")).not.toBeNull()

  await page.getByTestId("layout-sheet").click()

  await expect.poll(() => encounter()?.getAttribute("data-layout")).toBe("sheet")
  expect(document.querySelector(".encounter-sheet")).not.toBeNull()
  expect(document.querySelector(".encounter-sheet .inline-textarea")).not.toBeNull()
  expect(localStorage.getItem(LAYOUT_KEY)).toBe("sheet")

  // The sheet is the same live record, not a demo: edits still save.
  await page.getByTestId("cc-input").fill("Vomiting for 3 days")
  await expect.poll(savedCc, { timeout: 2000 }).toBe("Vomiting for 3 days")

  await page.getByTestId("layout-boxed").click()
  await expect.poll(() => encounter()?.getAttribute("data-layout")).toBe("boxed")
  expect(document.querySelector(".encounter-stack")).not.toBeNull()
})

it("restores the last chosen layout on the next visit", async () => {
  await page.viewport(1280, 900)
  localStorage.setItem(LAYOUT_KEY, "sheet")
  seed()
  await openEncounter()

  expect(document.querySelector('[data-testid="encounter"]')?.getAttribute("data-layout")).toBe("sheet")
  expect(document.querySelector(".encounter-sheet")).not.toBeNull()
})
