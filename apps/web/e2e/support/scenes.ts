import { mkdirSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, type Page } from '@playwright/test'

/**
 * Deterministic clinic + pharmacy documents and screenshot capture used by the
 * scene tests. Dates are generated in the clinic timezone (Asia/Bangkok) so
 * the calendar "today" views are stable whenever the suite runs.
 */

const pad = (value: number) => String(value).padStart(2, '0')

const bangkokDate = (offsetDays = 0): string => {
  const shifted = new Date(Date.now() + offsetDays * 86_400_000)
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(shifted)
  const pick = (type: string) => parts.find((part) => part.type === type)?.value ?? ''
  return `${pick('year')}-${pick('month')}-${pick('day')}`
}

/** Clinic-offset appointment timestamp, e.g. 2026-12-30T10:00:00+07:00. */
const clinicAt = (date: string, time: string): string => `${date}T${time}:00+07:00`

/** UTC instant for a Bangkok wall-clock time (Bangkok is UTC+7 all year). */
const bangkokInstant = (date: string, time: string): string => {
  const [hours, minutes] = time.split(':').map(Number)
  const utcHours = hours - 7
  if (utcHours >= 0) return `${date}T${pad(utcHours)}:${pad(minutes)}:00.000Z`
  const previous = new Date(`${date}T00:00:00Z`)
  previous.setUTCDate(previous.getUTCDate() - 1)
  return `${previous.toISOString().slice(0, 10)}T${pad(24 + utcHours)}:${pad(minutes)}:00.000Z`
}

const clinicScene = () => {
  const today = bangkokDate()
  const tomorrow = bangkokDate(1)
  return {
    clinic: {
      id: 'clinic-scene',
      name: 'Baan Sathorn Animal Clinic',
      address: '88 Narathiwas Rd, Bangkok',
      phone: '02-123-4567',
      email: 'hello@baansathorn.example',
      timezone: 'Asia/Bangkok',
      currency: 'THB',
      setupComplete: true,
    },
    owners: [
      {
        id: 'o-1',
        name: 'Somchai Jaidee',
        phone: '081-234-5678',
        email: 'somchai@example.com',
        address: '88 Narathiwas Rd, Bangkok',
        version: 1,
      },
      {
        id: 'o-2',
        name: 'Niran Wong',
        phone: '089-555-0101',
        email: 'niran@example.com',
        address: '12 Sukhumvit Soi 31, Bangkok',
        version: 1,
      },
    ],
    patients: [
      {
        id: 'p-1',
        ownerId: 'o-1',
        mrn: 'PT-2026-0001',
        name: 'Mali',
        species: 'Dog',
        breed: 'Golden Retriever',
        sex: 'Female',
        birthDate: '2022-04-10',
        weightKg: '28.50',
        microchip: '900123456789012',
        allergies: ['Penicillin'],
        medicalAlerts: ['Aggressive'],
        version: 1,
      },
      {
        id: 'p-2',
        ownerId: 'o-2',
        mrn: 'PT-2026-0002',
        name: 'Mochi',
        species: 'Cat',
        breed: 'Domestic Shorthair',
        sex: 'Female (spayed)',
        birthDate: '2023-09-01',
        weightKg: '4.20',
        allergies: [],
        medicalAlerts: [],
        version: 1,
      },
    ],
    appointments: [
      {
        id: 'a-1',
        patientId: 'p-1',
        startsAt: clinicAt(today, '09:00'),
        durationMin: 30,
        reason: 'Annual vaccination',
        vetName: 'Dr. Pim Chaiyasit',
        status: 'checked_in',
        version: 1,
      },
      {
        id: 'a-2',
        patientId: 'p-1',
        startsAt: clinicAt(today, '10:00'),
        durationMin: 30,
        reason: 'Second opinion',
        vetName: 'Dr. Pim Chaiyasit',
        status: 'booked',
        version: 1,
      },
      {
        id: 'a-3',
        patientId: 'p-2',
        startsAt: clinicAt(today, '11:00'),
        durationMin: 30,
        reason: 'Post-op recheck',
        vetName: 'Dr. Anan Suwan',
        status: 'in_consult',
        version: 1,
      },
      {
        id: 'a-4',
        patientId: 'p-2',
        startsAt: clinicAt(today, '14:00'),
        durationMin: 30,
        reason: 'Dental check',
        vetName: 'Dr. Pim Chaiyasit',
        status: 'booked',
        version: 1,
      },
      {
        id: 'a-5',
        patientId: 'p-2',
        startsAt: clinicAt(tomorrow, '09:30'),
        durationMin: 30,
        reason: 'Follow-up bloodwork',
        vetName: 'Dr. Anan Suwan',
        status: 'booked',
        version: 1,
      },
    ],
    visits: [
      {
        id: 'v-1',
        patientId: 'p-1',
        openedAt: bangkokInstant(today, '08:45'),
        cc: 'Annual health check and vaccination',
        hx: 'Healthy, eating well. Last vaccination 12 months ago. No vomiting or diarrhoea.',
        pe: {
          weightKg: '28.5',
          tempC: '38.4',
          heartRate: '96',
          respRate: '24',
          notes: 'Bright, alert and responsive. Mild tartar on left molars. No murmur.',
        },
        assessment: {
          notes: 'Healthy adult dog. Dental health discussed with owner.',
          diagnoses: [
            { id: 'd-1', description: 'Healthy annual examination', status: 'confirmed' },
            { id: 'd-2', description: 'Mild dental tartar', status: 'provisional' },
          ],
        },
        tx: {
          items: [
            { id: 't-1', description: 'Annual DHPPi + rabies booster (left hind limb)' },
            { id: 't-2', description: 'Nail trim and ear cleaning' },
          ],
        },
        rx: {
          items: [
            {
              id: 'r-1',
              medication: 'Apoquel 16 mg',
              dose: '1 tablet',
              route: 'Oral',
              frequency: 'Every 12 hours',
              duration: '7 days',
              quantity: '14 tablets',
              instructions: 'Give with food for itch relief.',
            },
          ],
        },
        plan: {
          text: 'Monitor vaccination site for 48 hours. Return if lethargy, vomiting or facial swelling. Brush teeth daily.',
          followUpDate: bangkokDate(365),
        },
        status: 'finalized',
        finalizedAt: bangkokInstant(today, '09:40'),
        amendments: [
          {
            id: 'am-1',
            visitId: 'v-1',
            authorId: 'Front Desk',
            reason: 'Owner clarified medication timing',
            content: 'Apoquel is given with breakfast and dinner, not on an empty stomach.',
            createdAt: bangkokInstant(today, '10:05'),
          },
        ],
        version: 2,
      },
      {
        id: 'v-2',
        patientId: 'p-1',
        openedAt: bangkokInstant(today, '10:30'),
        cc: 'Vomiting since yesterday evening',
        hx: 'Two episodes of yellow vomit after dinner. Appetite reduced, drinking normally.',
        pe: {
          weightKg: '28.2',
          tempC: '38.9',
          heartRate: '108',
          respRate: '28',
          notes: 'Mild cranial abdominal discomfort on palpation. Hydration adequate.',
        },
        assessment: {
          notes: 'Suspected mild gastritis; monitor for foreign body.',
          diagnoses: [{ id: 'd-3', description: 'Acute gastritis', status: 'provisional' }],
        },
        tx: { items: [{ id: 't-3', description: 'Subcutaneous fluids 300 ml' }] },
        rx: {
          items: [
            {
              id: 'r-2',
              medication: 'Cerenia 16 mg/ml',
              dose: '1.5 ml',
              route: 'Subcutaneous',
              frequency: 'Once daily',
              duration: '3 days',
              quantity: '3 syringes',
              instructions: 'Bring back if vomiting continues after 24 hours.',
            },
          ],
        },
        plan: { text: 'Small bland meals. Recheck tomorrow morning if still vomiting.', followUpDate: bangkokDate(1) },
        status: 'draft',
        amendments: [],
        version: 1,
      },
      {
        id: 'v-3',
        patientId: 'p-2',
        openedAt: bangkokInstant(today, '11:00'),
        cc: 'Post-operative recheck',
        hx: 'Spay performed 10 days ago. Incision clean, eating normally.',
        pe: {
          weightKg: '4.2',
          tempC: '38.3',
          heartRate: '150',
          respRate: '28',
          notes: 'Incision healing well, no discharge or swelling.',
        },
        assessment: {
          notes: 'Normal post-operative recovery.',
          diagnoses: [{ id: 'd-4', description: 'Normal post-op healing', status: 'confirmed' }],
        },
        tx: { items: [{ id: 't-4', description: 'Suture check' }] },
        rx: { items: [] },
        plan: { text: 'Return to normal activity. No further recheck needed.' },
        status: 'draft',
        amendments: [],
        version: 1,
      },
    ],
    attachments: [
      {
        id: 'att-doc-1',
        patientId: 'p-1',
        visitId: 'v-1',
        kind: 'document',
        caption: 'Annual lab panel',
        mime: 'application/pdf',
        bytes: 18_240,
        storage: 'local-idb',
        contentHash: 'scene-lab-hash',
        uploadStatus: 'uploaded',
        createdAt: bangkokInstant(today, '09:35'),
      },
    ],
    audit: [
      {
        id: 'au-1',
        action: 'visit.finalized',
        entityType: 'visit',
        entityId: 'v-1',
        summary: 'Finalized visit for Mali',
        occurredAt: bangkokInstant(today, '09:40'),
      },
    ],
  }
}

const pharmacyScene = () => {
  const today = bangkokDate()
  const created = `2026-12-01T03:00:00.000Z`
  const saleAt = bangkokInstant(today, '10:15')
  const dispensingAt = bangkokInstant(today, '11:10')
  const clinicalSaleAt = bangkokInstant(today, '11:15')
  return {
    pharmacy: {
      id: 'pharmacy-scene',
      name: 'Groundwork Pharmacy',
      address: '120 Silom Rd, Bangkok',
      phone: '02-555-0199',
      email: 'counter@groundwork-pharmacy.example',
      timezone: 'Asia/Bangkok',
      currency: 'THB',
      setupComplete: true,
      license: {
        licenseNumber: 'ภ.ย.3/2569-001',
        licenseType: 'ภ.ย.3',
        responsiblePractitioner: 'ภก. สมชาย ใจดี',
        premisesAddress: '120 Silom Rd, Bangkok',
        validFrom: '2026-01-01',
        validUntil: '2028-12-31',
      },
    },
    customers: [
      { id: 'cu-1', name: 'Somchai Jaidee', phone: '081-234-5678', nationalId: '1100000000001', version: 1 },
      { id: 'cu-2', name: 'Niran Wong', phone: '089-555-0101', version: 1 },
    ],
    prescriptions: [
      {
        id: 'rx-1',
        customerId: 'cu-1',
        patientName: 'Mali',
        species: 'Dog',
        prescriberName: 'Dr. Pim Chaiyasit',
        prescriptionNumber: 'RX-2026-0001',
        issuedAt: created,
        lines: [
          {
            id: 'rxl-1',
            medication: 'Amoxicillin 250 mg',
            dose: '1 capsule',
            route: 'Oral',
            frequency: 'Every 12 hours',
            duration: '7 days',
            quantity: '2 box',
            instructions: 'Give after food.',
          },
        ],
        createdAt: created,
        version: 1,
      },
    ],
    products: [
      {
        id: 'pr-1',
        name: 'Amoxicillin 250 mg',
        sku: 'AMOX-250',
        barcode: '8850001000011',
        category: 'medicine',
        type: 'medicine',
        brand: 'Siam Pharma',
        activeIngredient: 'Amoxicillin',
        strength: '250 mg',
        dosageForm: 'Capsule',
        species: 'Dog, Cat',
        registrationNumber: '1A 123/2569',
        regulatory: 'veterinary_medicine',
        unit: 'box',
        purchasePriceMinor: 12_000,
        sellingPriceMinor: 18_000,
        trackBatches: true,
        trackExpiry: true,
        minimumStock: 5,
        storageRequirements: 'Dry place below 30°C',
        version: 1,
      },
      {
        id: 'pr-2',
        name: 'Apoquel 16 mg',
        sku: 'APQ-16',
        category: 'medicine',
        type: 'medicine',
        brand: 'Zoetis',
        activeIngredient: 'Oclacitinib',
        strength: '16 mg',
        dosageForm: 'Tablet',
        species: 'Dog',
        regulatory: 'veterinary_medicine',
        unit: 'box',
        purchasePriceMinor: 32_000,
        sellingPriceMinor: 45_000,
        trackBatches: true,
        trackExpiry: true,
        requiresPrescription: true,
        minimumStock: 3,
        version: 1,
      },
      {
        id: 'pr-3',
        name: 'Royal Canin Renal Feline',
        sku: 'RC-RENAL',
        category: 'veterinary_food',
        type: 'food',
        brand: 'Royal Canin',
        regulatory: 'veterinary_food',
        unit: 'bag',
        purchasePriceMinor: 38_000,
        sellingPriceMinor: 52_000,
        trackBatches: false,
        trackExpiry: false,
        minimumStock: 2,
        version: 1,
      },
      {
        id: 'pr-4',
        name: 'Recovery Syringe 60 ml',
        sku: 'REC-SYR',
        category: 'medical_supply',
        type: 'supply',
        regulatory: 'general_retail',
        unit: 'piece',
        purchasePriceMinor: 3_500,
        sellingPriceMinor: 6_000,
        trackBatches: false,
        trackExpiry: false,
        minimumStock: 6,
        version: 1,
      },
    ],
    suppliers: [
      {
        id: 'sup-1',
        name: 'Siam Veterinary Supply',
        phone: '02-777-1000',
        email: 'orders@siamvet.example',
        address: '55 Lat Phrao Rd, Bangkok',
        version: 1,
      },
      {
        id: 'sup-2',
        name: 'Bangkok Pet Nutrition',
        phone: '02-888-2000',
        email: 'sales@bkkpetnutrition.example',
        version: 1,
      },
    ],
    purchases: [
      {
        id: 'pu-1',
        supplierId: 'sup-1',
        invoiceNumber: 'INV-2026-001',
        receivedAt: created,
        totalMinor: 240_000,
        lines: [{ id: 'pul-1', productId: 'pr-1', batchId: 'b-1', quantity: 20, unitCostMinor: 12_000 }],
        version: 1,
      },
      {
        id: 'pu-2',
        supplierId: 'sup-1',
        invoiceNumber: 'INV-2026-002',
        receivedAt: created,
        totalMinor: 384_000,
        lines: [
          { id: 'pul-2', productId: 'pr-2', batchId: 'b-2', quantity: 12, unitCostMinor: 32_000 },
          { id: 'pul-3', productId: 'pr-4', batchId: 'b-4', quantity: 4, unitCostMinor: 3_500 },
        ],
        version: 1,
      },
    ],
    batches: [
      { id: 'b-1', productId: 'pr-1', batchNumber: 'AMX-001', expiryDate: '2027-06', receivedAt: created, unitCostMinor: 12_000, purchaseId: 'pu-1', version: 1 },
      { id: 'b-2', productId: 'pr-2', batchNumber: 'APQ-001', expiryDate: '2027-03', receivedAt: created, unitCostMinor: 32_000, purchaseId: 'pu-2', version: 1 },
      { id: 'b-3', productId: 'pr-3', batchNumber: 'N/A', receivedAt: created, unitCostMinor: 38_000, version: 1 },
      { id: 'b-4', productId: 'pr-4', batchNumber: 'N/A', receivedAt: created, unitCostMinor: 3_500, purchaseId: 'pu-2', version: 1 },
    ],
    stockMovements: [
      { id: 'm-1', productId: 'pr-1', batchId: 'b-1', type: 'purchase_received', quantityDelta: 20, occurredAt: created, sourceType: 'purchase', sourceId: 'pu-1', version: 1 },
      { id: 'm-2', productId: 'pr-1', batchId: 'b-1', type: 'retail_sale', quantityDelta: -2, occurredAt: saleAt, sourceType: 'sale', sourceId: 'sale-1', version: 1 },
      { id: 'm-3', productId: 'pr-1', batchId: 'b-1', type: 'clinical_dispensing', quantityDelta: -2, occurredAt: dispensingAt, sourceType: 'dispensing', sourceId: 'disp-1', version: 1 },
      { id: 'm-4', productId: 'pr-2', batchId: 'b-2', type: 'purchase_received', quantityDelta: 12, occurredAt: created, sourceType: 'purchase', sourceId: 'pu-2', version: 1 },
      { id: 'm-5', productId: 'pr-3', batchId: 'b-3', type: 'purchase_received', quantityDelta: 6, occurredAt: created, sourceType: 'purchase', sourceId: 'pu-3', version: 1 },
      { id: 'm-6', productId: 'pr-4', batchId: 'b-4', type: 'purchase_received', quantityDelta: 4, occurredAt: created, sourceType: 'purchase', sourceId: 'pu-2', version: 1 },
    ],
    dispensings: [
      {
        id: 'disp-1',
        prescriptionId: 'rx-1',
        customerId: 'cu-1',
        lines: [{ id: 'dl-1', productId: 'pr-1', batchId: 'b-1', quantity: 2, unitPriceMinor: 18_000, prescriptionLineId: 'rxl-1' }],
        dispensedAt: dispensingAt,
        saleId: 'sale-2',
        version: 1,
      },
    ],
    sales: [
      {
        id: 'sale-1',
        number: 'SL-2026-0001',
        kind: 'retail',
        customerId: 'cu-2',
        customerName: 'Niran Wong',
        lines: [
          { id: 'sl-1', productId: 'pr-1', batchId: 'b-1', description: 'Amoxicillin 250 mg', quantity: 2, unitPriceMinor: 18_000 },
        ],
        discountMinor: 0,
        totalMinor: 36_000,
        status: 'paid',
        payments: [{ id: 'pay-1', method: 'cash', amountMinor: 36_000, paidAt: saleAt, status: 'confirmed' }],
        createdAt: saleAt,
        closedAt: saleAt,
        version: 1,
      },
      {
        id: 'sale-2',
        number: 'SL-2026-0002',
        kind: 'clinical',
        customerId: 'cu-1',
        customerName: 'Somchai Jaidee',
        prescriptionId: 'rx-1',
        lines: [
          {
            id: 'sl-2',
            productId: 'pr-1',
            batchId: 'b-1',
            description: 'Amoxicillin 250 mg',
            quantity: 2,
            unitPriceMinor: 18_000,
            sourceType: 'dispensing',
            sourceId: 'disp-1',
          },
        ],
        discountMinor: 0,
        totalMinor: 36_000,
        status: 'paid',
        payments: [{ id: 'pay-2', method: 'qr', amountMinor: 36_000, paidAt: clinicalSaleAt, reference: 'QR-8891', status: 'confirmed' }],
        createdAt: clinicalSaleAt,
        closedAt: clinicalSaleAt,
        version: 1,
      },
    ],
    refunds: [],
    audit: [
      { id: 'pau-1', action: 'product.created', entityType: 'product', entityId: 'pr-1', summary: 'Added Amoxicillin 250 mg', occurredAt: created },
      { id: 'pau-2', action: 'sale.paid', entityType: 'sale', entityId: 'sale-1', summary: 'Sale SL-2026-0001 paid THB 360.00', occurredAt: saleAt },
      { id: 'pau-3', action: 'dispensing.created', entityType: 'dispensing', entityId: 'disp-1', summary: 'Dispensed 2 box Amoxicillin 250 mg', occurredAt: dispensingAt },
    ],
  }
}

export interface SceneSeedOptions {
  theme?: 'light' | 'dark' | 'system'
  locale?: 'en' | 'th'
  clinic?: boolean
  pharmacy?: boolean
}

/** Seeds both documents and UI preferences before the app boots. */
export const seedScene = async (page: Page, options: SceneSeedOptions = {}) => {
  const { theme = 'light', locale = 'en', clinic = true, pharmacy = true } = options
  const clinicDoc = clinic ? clinicScene() : null
  const pharmacyDoc = pharmacy ? pharmacyScene() : null
  await page.addInitScript(
    ({ clinicState, pharmacyState, nextTheme, nextLocale }) => {
      window.localStorage.clear()
      if (clinicState) window.localStorage.setItem('vetcare:state:v1', JSON.stringify(clinicState))
      if (pharmacyState) window.localStorage.setItem('vetcare:pharmacy-state:v1', JSON.stringify(pharmacyState))
      window.localStorage.setItem('clinicbook:theme', nextTheme)
      window.localStorage.setItem('vet.locale', nextLocale)
    },
    { clinicState: clinicDoc, pharmacyState: pharmacyDoc, nextTheme: theme, nextLocale: locale },
  )
}

/** Writes a reviewable screenshot into docs/screenshots/<app>/ and checks it is non-trivial. */
export const captureScene = async (
  page: Page,
  app: 'web' | 'hotel',
  name: string,
  options: { fullPage?: boolean } = {},
) => {
  const file = fileURLToPath(new URL(`../../../../docs/screenshots/${app}/${name}.png`, import.meta.url))
  mkdirSync(fileURLToPath(new URL(`../../../../docs/screenshots/${app}/`, import.meta.url)), { recursive: true })
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(200)
  await page.screenshot({ path: file, fullPage: options.fullPage ?? true, animations: 'disabled' })
  expect(statSync(file).size).toBeGreaterThan(8_000)
  return file
}
