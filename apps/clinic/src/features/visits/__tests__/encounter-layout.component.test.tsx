import "@/shared/styles/index.css"
import { afterEach, expect, it } from "vitest"
import { cleanup, render } from "vitest-browser-react"
import { page } from "vitest/browser"
import { ClinicProvider, useClinic } from "@/app/store/store"
import { LocaleProvider } from "@/shared/lib/i18n"
import { Encounter } from "@/features/visits/encounter"

/**
 * The encounter is one structured page: every section is on it, the section
 * index jumps between them, and edits save straight into the visit.
 */

const STORAGE_KEY = "vetcare:state:v1"

const seed = () =>
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      clinic: { id: "c-1", name: "Layout Clinic", timezone: "Asia/Bangkok", currency: "THB", setupComplete: true },
      owners: [{ id: "o-1", name: "Kanya", phone: "0810000000", version: 1 }],
      patients: [{ id: "p-1", ownerId: "o-1", mrn: "PT-2026-0001", name: "Moo Daeng", species: "Dog", breed: "", sex: "Male", birthDate: "2021-03-12", allergies: [], medicalAlerts: [], version: 1 }],
      appointments: [],
      visits: [
        {
          id: "v-1",
          patientId: "p-1",
          openedAt: new Date().toISOString(),
          cc: "Vomiting for 2 days",
          hx: "",
          pe: { weightKg: "", tempC: "", heartRate: "", respRate: "", notes: "" },
          assessment: { notes: "", diagnoses: [] },
          tx: { items: [] },
          rx: { items: [] },
          plan: { text: "" },
          version: 1,
        },
      ],
      attachments: [],
      audit: [],
    }),
  )

const savedCc = () => {
  const raw = localStorage.getItem(STORAGE_KEY)
  return raw ? (JSON.parse(raw).visits[0]?.cc as string) : undefined
}

const encounter = () => document.querySelector('[data-testid="encounter"]')

/** Renders the encounter once the store has hydrated the seeded document. */
const Harness = () => {
  const { data, hydrated } = useClinic()
  const visit = data.visits[0]
  const patient = data.patients[0]
  if (!hydrated || !visit || !patient) return null
  return <Encounter visit={visit} patient={patient} onBackToProfile={() => {}} onCloseVisit={() => {}} />
}

const openEncounter = async () => {
  await render(
    <LocaleProvider>
      <ClinicProvider>
        <Harness />
      </ClinicProvider>
    </LocaleProvider>,
  )
  await expect.poll(() => encounter(), { timeout: 2000 }).not.toBeNull()
}

afterEach(() => {
  cleanup()
  localStorage.clear()
})

it("renders every section on one page with a matching section index", async () => {
  await page.viewport(1280, 900)
  seed()
  await openEncounter()

  const ids = ["cc", "hx", "pe", "assessment", "tx", "rx", "plan", "photos"]
  for (const id of ids) {
    expect(document.getElementById(`section-${id}`)).not.toBeNull()
  }
  const links = [...document.querySelectorAll(".section-nav a")]
  expect(links.map((link) => link.getAttribute("href"))).toEqual(ids.map((id) => `#section-${id}`))
})

it("switches between split sections and one document, and remembers the choice", async () => {
  await page.viewport(1280, 900)
  seed()
  await openEncounter()

  expect(document.querySelector('[data-testid="encounter-document"]')).toBeNull()
  await page.getByTestId("layout-single").click()
  await expect.poll(() => document.querySelector('[data-testid="encounter-document"]')).not.toBeNull()
  const single = page.getByTestId("single-input")
  await expect.element(single).toBeVisible()
  expect((single.element() as HTMLTextAreaElement).value).toContain("CC: Vomiting for 2 days")
  expect(localStorage.getItem("vetcare:encounter-layout:v2")).toBe("single")

  // The one-box note writes back into the visit's own fields.
  await single.fill("CC: Vomiting for 4 days")
  await expect.poll(savedCc, { timeout: 2000 }).toBe("Vomiting for 4 days")

  await page.getByTestId("layout-split").click()
  await expect.poll(() => document.querySelector('[data-testid="encounter-document"]')).toBeNull()
  expect(localStorage.getItem("vetcare:encounter-layout:v2")).toBe("split")
})

it("saves an edit into the visit", async () => {
  await page.viewport(1280, 900)
  seed()
  await openEncounter()

  const cc = document.querySelector('[data-testid="cc-input"]') as HTMLTextAreaElement
  expect(cc.value).toBe("Vomiting for 2 days")
  await page.getByTestId("cc-input").fill("Vomiting for 3 days")
  await expect.poll(savedCc, { timeout: 2000 }).toBe("Vomiting for 3 days")
})

it("opens the review summary", async () => {
  await page.viewport(1280, 900)
  seed()
  await openEncounter()

  await page.getByTestId("open-review").click()
  await expect.poll(() => document.querySelector('[data-testid="review-summary"]')).not.toBeNull()
})
