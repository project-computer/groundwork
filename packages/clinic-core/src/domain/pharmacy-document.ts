import type { AuditEvent } from './types'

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
  paymentMethods?: PaymentMethod[]
}

interface Customer {
  id: string
  name: string
  phone?: string
  nationalId?: string
  address?: string
  version: number
}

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

export interface PharmacyPrescription {
  id: string
  customerId?: string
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

export const REGULATORY_CLASSIFICATIONS = ['veterinary_medicine', 'veterinary_food', 'general_retail', 'medical_supply', 'controlled', 'unclassified'] as const
export type RegulatoryClassification = (typeof REGULATORY_CLASSIFICATIONS)[number]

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
  unit: string
  purchasePriceMinor: number
  sellingPriceMinor: number
  trackBatches: boolean
  trackExpiry: boolean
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

export interface Batch {
  id: string
  productId: string
  batchNumber: string
  expiryDate?: string
  receivedAt: string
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

export interface PurchaseLine {
  id: string
  productId: string
  batchId: string
  quantity: number
  unitCostMinor: number
}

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

export interface SaleLine {
  id: string
  productId?: string
  batchId?: string
  description: string
  quantity: number
  unitPriceMinor: number
  sourceType?: 'dispensing' | 'prescription' | 'manual'
  sourceId?: string
}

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

export interface Sale {
  id: string
  number: string
  kind: SaleKind
  customerId?: string
  customerName?: string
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

export interface Refund {
  id: string
  saleId: string
  amountMinor: number
  reason: string
  restocked: boolean
  refundedAt: string
  version: number
}

export interface DispensingLine {
  id: string
  productId: string
  batchId: string
  quantity: number
  unitPriceMinor: number
  prescriptionLineId?: string
}

export interface Dispensing {
  id: string
  prescriptionId: string
  customerId?: string
  lines: DispensingLine[]
  dispensedAt: string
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
