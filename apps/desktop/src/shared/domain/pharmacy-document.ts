import type { AuditEvent } from './types'

/**
 * The pharmacy document: its own local store, its own sync tenant, and its
 * own identity. It is a standalone pharmacy POS, not the veterinary clinic's
 * record. The two systems share UI primitives and nothing else, so the clinic
 * can grow its own medicine management without touching the pharmacy ledger.
 */

interface PharmacyLicense {
  licenseNumber: string
  /** The form family the license covers, e.g. ข.ย.3 or ข.ย.6. */
  licenseType: string
  responsiblePractitioner: string
  premisesAddress: string
  validFrom?: string
  validUntil?: string
  conditions?: string
  updatedAt?: string
}

/** The pharmacy store itself: the tenant identity shown across the workspace. */
export interface PharmacyIdentity {
  id: string
  name: string
  address?: string
  phone?: string
  email?: string
  timezone: string
  currency: string
  setupComplete?: boolean
  license?: PharmacyLicense
  /** Enabled payment methods; undefined means every method. */
  paymentMethods?: PaymentMethod[]
}

/** A person buying from the pharmacy (not a clinic Owner). */
interface Customer {
  id: string
  name: string
  phone?: string
  /** Required by the ข.ย. registers for controlled sales. */
  nationalId?: string
  address?: string
  version: number
}

/** One medication row as written on the prescription presented. */
export interface PrescriptionLine {
  id: string
  medication: string
  dose?: string
  route?: string
  frequency?: string
  duration?: string
  quantity?: string
  instructions?: string
}

/**
 * A prescription presented to the pharmacy: the paper or electronic source
 * for dispensing. It is not a clinic Visit and carries its own patient and
 * prescriber details.
 */
export interface PharmacyPrescription {
  id: string
  customerId?: string
  /** The buyer's name as written on the prescription, when no Customer record exists yet. */
  customerName?: string
  patientName: string
  species?: string
  prescriberName?: string
  prescriptionNumber?: string
  issuedAt?: string
  lines: PrescriptionLine[]
  createdAt: string
  version: number
}

export const PRODUCT_CATEGORIES = ['medicine', 'veterinary_food', 'pet_food', 'accessory', 'medical_supply'] as const
export type ProductCategory = (typeof PRODUCT_CATEGORIES)[number]

export const PRODUCT_TYPES = ['medicine', 'food', 'accessory', 'supply'] as const
export type ProductType = (typeof PRODUCT_TYPES)[number]

/**
 * What a product legally is. This records the operator's classification; it
 * is never proof of compliance or of ข.ย. eligibility by itself.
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
  /** Dispensed through a prescription, never sold at the retail counter. */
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
  sourceType?: 'dispensing' | 'prescription' | 'manual'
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
 * A financial transaction: either a retail POS sale or a bill for dispensed
 * items. An open sale is a held bill; settling it allocates stock and records
 * payment.
 */
export interface Sale {
  id: string
  /** Human-readable sequence, e.g. SL-2026-0001. */
  number: string
  kind: SaleKind
  customerId?: string
  customerName?: string
  /** The prescription this bill came from, when applicable. */
  prescriptionId?: string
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
  /** The prescription row this line supplies, when it came from one. */
  prescriptionLineId?: string
}

/**
 * What was actually supplied, kept apart from the prescription (what the
 * prescriber wrote). Never assume a prescription was dispensed or billed.
 */
export interface Dispensing {
  id: string
  prescriptionId: string
  customerId?: string
  lines: DispensingLine[]
  dispensedAt: string
  /** Set once this dispensing was billed, so it can never be billed twice. */
  saleId?: string
  version: number
}

export interface PharmacyState {
  pharmacy: PharmacyIdentity
  customers: Customer[]
  prescriptions: PharmacyPrescription[]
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
 * Every collection the pharmacy document must carry. Mirrors
 * `apps/core/fixtures/pharmacy-document.json`, pinned by the TS guard and the Rust
 * `validate_pharmacy_state`.
 */
export const PHARMACY_STATE_COLLECTIONS = [
  'customers',
  'prescriptions',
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

/** An empty pharmacy store; setup fills the identity. */
export const createEmptyPharmacyState = (): PharmacyState => ({
  pharmacy: {
    id: crypto.randomUUID(),
    name: '',
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    currency: 'THB',
    setupComplete: false,
  },
  customers: [],
  prescriptions: [],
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
