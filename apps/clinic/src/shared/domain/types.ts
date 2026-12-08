/**
 * The clinic document (ADR 0012): one JSON document in the local store —
 * SQLite on the desktop, localStorage in the browser. Scope is the P0
 * validation build: Patients, Visits (the clinical encounter) and Settings.
 * Cloud sync, inventory, billing, scheduling and RBAC return after the core
 * workflow is validated (see docs/design-plan).
 */

/** The ข.ย.3 license profile kept on the clinic record (see CONTEXT.md).
 * Recording it is not proof of compliance: the operator validates it. */
interface PharmacyLicense {
  licenseNumber: string
  licenseType: string
  responsiblePractitioner: string
  premisesAddress: string
  validFrom?: string
  validUntil?: string
  conditions?: string
  updatedAt?: string
}

/** Clinic identity — the tenant record shown across the workspace. */
interface Clinic {
  id: string
  name: string
  address?: string
  phone?: string
  email?: string
  timezone: string
  currency: string
  /** False only on a freshly created document until first-run names the
   * clinic (issue 0006). Undefined counts as initialised so documents from
   * before the flag existed never see the onboarding screen. */
  setupComplete?: boolean
  /** The pharmacy license profile, when the clinic keeps one. */
  license?: PharmacyLicense
  /** Enabled payment methods; undefined means every method (see PAYMENT_METHODS). */
  paymentMethods?: PaymentMethod[]
}

/** The person responsible for one or more Patients (see CONTEXT.md). */
export interface Owner {
  id: string
  name: string
  phone: string
  email?: string
  address?: string
  version: number
}

export const SPECIES = ['Dog', 'Cat', 'Rabbit', 'Bird', 'Other'] as const
export type Species = (typeof SPECIES)[number]

export const SEXES = ['Male', 'Female', 'Male (neutered)', 'Female (spayed)', 'Unknown'] as const
export type Sex = (typeof SEXES)[number]

/** An animal receiving care at the clinic. Identified by its MRN. */
export interface Patient {
  id: string
  ownerId: string
  mrn: string
  name: string
  species: Species
  breed: string
  sex: Sex
  birthDate: string
  weightKg?: string
  microchip?: string
  allergies: string[]
  medicalAlerts: string[]
  version: number
}

export type AppointmentStatus =
  | 'booked'
  | 'checked_in'
  | 'in_consult'
  | 'completed'
  | 'cancelled'
  | 'no_show'

/**
 * A scheduled future encounter between a Patient and a veterinarian
 * (see CONTEXT.md). The veterinarian is recorded as a free-text name —
 * the P0 build has no staff directory; the identity field returns when
 * accounts do.
 */
export interface Appointment {
  id: string
  patientId: string
  startsAt: string
  durationMin: number
  reason: string
  vetName: string
  status: AppointmentStatus
  version: number
}

/** Structured PE measurements (all strings — the form owns parsing). */
interface Vitals {
  weightKg: string
  tempC: string
  heartRate: string
  respRate: string
}

/** One prescribed medication row (RX). */
interface Prescription {
  id: string
  medication: string
  dose: string
  route: string
  frequency: string
  duration: string
  quantity?: string
  instructions?: string
}

/** One treatment performed at the clinic (TX). */
interface Treatment {
  id: string
  description: string
}

export interface Diagnosis {
  id: string
  description: string
  status: 'provisional' | 'confirmed'
}

/**
 * A single clinical encounter (see CONTEXT.md). One page, seven labelled
 * sections — CC, Hx, PE, Assessment, TX, RX, Plan. The encounter saves
 * continuously and stays editable: corrections happen in place (the
 * immutable-records policy returns with the amendment feature, if clinics
 * need one). A review dialog offers a readable summary; the appointment
 * lifecycle (not the record) tracks whether the day's work is finished.
 */
export interface Visit {
  id: string
  patientId: string
  /** Set when the visit was opened from an appointment. */
  appointmentId?: string
  openedAt: string
  /** Chief complaint — the main reason for the visit. */
  cc: string
  /** History — present illness and relevant background. */
  hx: string
  /** Physical examination — structured measurements plus findings. */
  pe: Vitals & { notes: string }
  /** Clinical impression — diagnosis list plus notes. */
  assessment: { notes: string; diagnoses: Diagnosis[] }
  /** Treatment performed at the clinic. */
  tx: { items: Treatment[] }
  /** Medication prescribed or dispensed. */
  rx: { items: Prescription[] }
  /** Next steps, owner instructions and follow-up. */
  plan: { text: string; followUpDate?: string }
  version: number
}

/**
 * A photo or document attached to a patient (optionally to one visit).
 * Metadata lives in the document; the image bytes live beside it — the
 * filesystem under the desktop app's data directory ('local-file'),
 * IndexedDB in the browser ('local-idb') — see shared/api/photos.ts. The cloud
 * tier later adds 'cloud' plus an upload queue without a migration.
 */
export interface Attachment {
  id: string
  patientId: string
  visitId?: string
  kind: 'photo' | 'document'
  caption: string
  mime: string
  bytes: number
  storage: 'local-file' | 'local-idb' | 'cloud'
  /** File name inside the app's photos directory ('local-file' only). */
  storageKey?: string
  /** SHA-256 of the bytes — retrying the same photo never duplicates it. */
  contentHash?: string
  createdAt: string
}

/**
 * Pharmacy catalog and stock (see CONTEXT.md). The pharmacy shares the clinic
 * document so a medicine dispensed in a visit and one sold at the counter
 * debit the same ledger. Quantities are always the sum of `StockMovement`
 * rows for a batch — no record stores an editable "current stock".
 */

export const PRODUCT_CATEGORIES = ['medicine', 'veterinary_food', 'pet_food', 'accessory', 'medical_supply'] as const
export type ProductCategory = (typeof PRODUCT_CATEGORIES)[number]

export const PRODUCT_TYPES = ['medicine', 'food', 'accessory', 'supply'] as const
export type ProductType = (typeof PRODUCT_TYPES)[number]

/**
 * What a product legally is. This records the operator's classification; it
 * is never proof of compliance or of ข.ย.3 eligibility by itself.
 */
export const REGULATORY_CLASSIFICATIONS = ['veterinary_medicine', 'veterinary_food', 'general_retail', 'medical_supply', 'controlled', 'unclassified'] as const
export type RegulatoryClassification = (typeof REGULATORY_CLASSIFICATIONS)[number]

/** A catalog item: medicine, food, accessory or medical supply. */
export interface Product {
  id: string
  name: string
  sku: string
  barcode?: string
  category: ProductCategory
  type: ProductType
  brand?: string
  activeIngredient?: string
  strength?: string
  dosageForm?: string
  species?: string
  registrationNumber?: string
  regulatory: RegulatoryClassification
  /** Stock unit, e.g. bottle, box, tablet. */
  unit: string
  /** Integer minor units (satang for THB) — ADR 0005. */
  purchasePriceMinor: number
  sellingPriceMinor: number
  trackBatches: boolean
  trackExpiry: boolean
  /** Dispensed through a prescription (visit), never sold at the retail counter. */
  requiresPrescription?: boolean
  minimumStock: number
  storageRequirements?: string
  version: number
}

export interface Supplier {
  id: string
  name: string
  phone?: string
  email?: string
  address?: string
  version: number
}

/** One received lot. Remaining quantity is derived from its movements. */
export interface Batch {
  id: string
  productId: string
  /** Supplier lot number; `N/A` for products that do not track batches. */
  batchNumber: string
  /** Expiry month (`YYYY-MM`) when the product tracks expiry. */
  expiryDate?: string
  receivedAt: string
  /** Integer minor units per stock unit. */
  unitCostMinor: number
  purchaseId?: string
  version: number
}

const STOCK_MOVEMENT_TYPES = [
  'purchase_received',
  'retail_sale',
  'clinical_dispensing',
  'customer_return',
  'supplier_return',
  'expired',
  'damaged',
  'stock_count',
  'internal_consumption',
] as const
export type StockMovementType = (typeof STOCK_MOVEMENT_TYPES)[number]

type StockSourceType = 'purchase' | 'sale' | 'dispensing' | 'adjustment' | 'refund'

/**
 * One append-only change to a batch's quantity. Positive adds stock, negative
 * removes it; the business transaction that caused it is kept in `sourceId`.
 */
export interface StockMovement {
  id: string
  productId: string
  batchId: string
  type: StockMovementType
  quantityDelta: number
  occurredAt: string
  sourceType: StockSourceType
  sourceId: string
  reason?: string
  version: number
}

/** One received product within a Purchase. */
export interface PurchaseLine {
  id: string
  productId: string
  batchId: string
  quantity: number
  unitCostMinor: number
}

/** A supplier invoice received into stock. */
export interface Purchase {
  id: string
  supplierId: string
  invoiceNumber: string
  receivedAt: string
  totalMinor: number
  lines: PurchaseLine[]
  version: number
}

export const PAYMENT_METHODS = ['cash', 'bank_transfer', 'qr', 'card', 'other'] as const
export type PaymentMethod = (typeof PAYMENT_METHODS)[number]

/** One line of a sale. Stock lines carry the batch the ledger actually consumed. */
export interface SaleLine {
  id: string
  productId?: string
  batchId?: string
  description: string
  quantity: number
  unitPriceMinor: number
  /** What this line bills, so one source transaction can never be billed twice. */
  sourceType?: 'dispensing' | 'visit' | 'manual'
  sourceId?: string
}

/** Money received for a sale. A payment is a record, never an editable total. */
export interface Payment {
  id: string
  method: PaymentMethod
  amountMinor: number
  paidAt: string
  reference?: string
  status: 'confirmed' | 'reversed'
}

export type SaleStatus = 'open' | 'paid' | 'voided'
export type SaleKind = 'retail' | 'clinical'

/**
 * A financial transaction: either a retail POS sale or a clinical bill. An
 * open sale is a held bill; settling it allocates stock and records payment.
 */
export interface Sale {
  id: string
  /** Human-readable sequence, e.g. SL-2026-0001. */
  number: string
  kind: SaleKind
  customerName?: string
  patientId?: string
  /** The clinical encounter this bill came from, when applicable. */
  visitId?: string
  lines: SaleLine[]
  discountMinor: number
  totalMinor: number
  status: SaleStatus
  payments: Payment[]
  createdAt: string
  closedAt?: string
  version: number
}

/** A refund against a paid sale. Restocking the stock is a separate decision. */
export interface Refund {
  id: string
  saleId: string
  amountMinor: number
  reason: string
  restocked: boolean
  refundedAt: string
  version: number
}

/** One supplied item within a Dispensing, tied to the batch it came from. */
export interface DispensingLine {
  id: string
  productId: string
  batchId: string
  quantity: number
  unitPriceMinor: number
  /** The RX row this line supplies, when it came from a visit. */
  prescriptionItemId?: string
}

/**
 * What was actually supplied, kept apart from the prescription (what the
 * veterinarian wrote). Never assume a prescription was dispensed or billed.
 */
export interface Dispensing {
  id: string
  visitId: string
  patientId: string
  lines: DispensingLine[]
  dispensedAt: string
  /** Set once this dispensing was billed, so it can never be billed twice. */
  saleId?: string
  version: number
}

/** Append-only trail of who changed what, for the clinical record. */
export interface AuditEvent {
  id: string
  action: string
  entityType: string
  entityId: string
  summary: string
  occurredAt: string
}

export interface ClinicState {
  clinic: Clinic
  owners: Owner[]
  patients: Patient[]
  appointments: Appointment[]
  visits: Visit[]
  attachments: Attachment[]
  products: Product[]
  suppliers: Supplier[]
  purchases: Purchase[]
  batches: Batch[]
  stockMovements: StockMovement[]
  dispensings: Dispensing[]
  sales: Sale[]
  refunds: Refund[]
  audit: AuditEvent[]
}

/**
 * The collection keys every clinic document must carry. The fixture
 * (`fixtures/clinic-document.json`) is the single source: the Rust guards
 * (`validate_state`, the sync server) derive their lists from its top-level
 * arrays, and tests pin this list to the fixture in both directions — a
 * collection added here without the fixture, or there without here, fails CI.
 */
export const CLINIC_STATE_COLLECTIONS = [
  'owners',
  'patients',
  'appointments',
  'visits',
  'attachments',
  'products',
  'suppliers',
  'purchases',
  'batches',
  'stockMovements',
  'dispensings',
  'sales',
  'refunds',
  'audit',
] as const

/** An empty, uninitialised document — onboarding fills the clinic identity. */
export const createEmptyClinicState = (): ClinicState => ({
  clinic: {
    id: crypto.randomUUID(),
    name: '',
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    currency: 'THB',
    setupComplete: false,
  },
  owners: [],
  patients: [],
  appointments: [],
  visits: [],
  attachments: [],
  products: [],
  suppliers: [],
  purchases: [],
  batches: [],
  stockMovements: [],
  dispensings: [],
  sales: [],
  refunds: [],
  audit: [],
})

/** A blank visit with every section present — the reducer never sees
 * undefined section objects on documents saved by older builds. */
export const newVisit = (id: string, patientId: string, openedAt: string): Visit => ({
  id,
  patientId,
  openedAt,
  cc: '',
  hx: '',
  pe: { weightKg: '', tempC: '', heartRate: '', respRate: '', notes: '' },
  assessment: { notes: '', diagnoses: [] },
  tx: { items: [] },
  rx: { items: [] },
  plan: { text: '' },
  version: 1,
})

/** Backfills sections a document saved by an older build may be missing and
 * strips fields the editable-visit model retired (status, finalizedAt). */
export const normalizeVisit = (visit: Visit): Visit => {
  const { status: _status, finalizedAt: _finalizedAt, ...rest } = visit as Visit & Record<string, unknown>
  const blank = newVisit(rest.id, rest.patientId, rest.openedAt)
  return {
    ...blank,
    ...rest,
    pe: { ...blank.pe, ...visit.pe },
    assessment: { ...blank.assessment, ...visit.assessment },
    tx: { items: visit.tx?.items ?? [] },
    rx: { items: visit.rx?.items ?? [] },
    plan: { ...blank.plan, ...visit.plan },
  }
}
