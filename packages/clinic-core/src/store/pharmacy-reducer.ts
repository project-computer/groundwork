import { allocateFromLedger, batchRemaining, isExpired, ledgerWith, stockLedger } from '../domain/pharmacy'
import { defaultReducerPorts, type ReducerPorts } from '../ports'
import { nextSaleNumber, saleRefundedMinor } from '../domain/billing'
import { PAYMENT_METHODS, type Batch, type Dispensing, type DispensingLine, type Payment, type PaymentMethod, type PharmacyIdentity, type PharmacyPrescription, type PharmacyState, type PrescriptionLine, type Product, type Purchase, type PurchaseLine, type Refund, type Sale, type SaleKind, type SaleLine, type StockMovement, type StockMovementType, type Supplier } from '../domain/pharmacy-document'
import type { AuditEvent } from '../domain/types'
import { todayKey } from '../lib/format'
import type { SyncConfig } from '../sync/types'
import type { SyncOutcome, SyncResolution, SyncStatus } from '../sync/engine'

/**
 * The pharmacy reducer, split from the provider (multiplatform plan T1.1):
 * pure transitions only — including the sync-authority gate and FEFO sale
 * preparation. The provider in pharmacy-store.tsx owns hydration,
 * debounced saves and polling.
 */

interface PharmacyRejection {
  code: string
  message: string
  at: string
}

type SaveStatus = 'idle' | 'saving' | 'saved' | 'failed'

export interface PharmacySession {
  saveStatus: SaveStatus
  savedAt?: string
  saveError?: string
  lastRejection?: PharmacyRejection
  /** Server connection; undefined while sync is off. */
  syncConfig?: SyncConfig
  /** This installation's id, as it appears in the server's device list. */
  syncDeviceId?: string
  syncStatus: SyncStatus
  syncedAt?: string
  /** The server version this device last matched. */
  serverVersion?: number
  syncError?: string
  syncConflict?: PharmacySyncConflict
  /** The user's pending answer to a conflict; consumed by the next sync cycle. */
  syncResolution?: SyncResolution
  /** A local change has not been acknowledged by the sync server yet. */
  syncDirty: boolean
}

/** Another device's copy that conflicted with this device's unsynced edits. */
interface PharmacySyncConflict {
  version: number
  /** Null when the conflicting copy itself could not be fetched. */
  document: PharmacyState | null
}

export interface PharmacyStore {
  data: PharmacyState
  session: PharmacySession
}

export const initialPharmacySession: PharmacySession = { saveStatus: 'idle', syncStatus: 'disabled', syncDirty: false }


export type StockAdjustmentKind = Extract<StockMovementType, 'stock_count' | 'damaged' | 'expired' | 'supplier_return' | 'internal_consumption'>

interface SaleLineInput {
  productId?: string
  /** Kept for sourced lines (a dispensing), which must not consume stock twice. */
  batchId?: string
  description: string
  quantity: number
  unitPriceMinor: number
  sourceType?: SaleLine['sourceType']
  sourceId?: string
}

interface PaymentInput {
  method: PaymentMethod
  /** Defaults to the bill total; any other value is refused. */
  amountMinor?: number
  reference?: string
}

export type PharmacyAction =
  | { type: 'session'; patch: Partial<PharmacySession> }
  | { type: 'hydrate'; data: PharmacyState; syncConfig?: SyncConfig | null; unsynced?: boolean; deviceId?: string }
  | { type: 'restore'; data: PharmacyState }
  | { type: 'pharmacyUpdate'; patch: Partial<Omit<PharmacyIdentity, 'id'>> }
  | { type: 'productCreate'; product: Omit<Product, 'id' | 'version'> & { id?: string } }
  | { type: 'productUpdate'; id: string; patch: Partial<Omit<Product, 'id' | 'version'>> }
  | { type: 'supplierCreate'; supplier: Omit<Supplier, 'id' | 'version'> & { id?: string } }
  | { type: 'supplierUpdate'; id: string; patch: Partial<Omit<Supplier, 'id' | 'version'>> }
  | { type: 'purchaseReceive'; supplierId: string; invoiceNumber: string; receivedAt?: string; lines: { productId: string; batchNumber: string; expiryDate?: string; quantity: number; unitCostMinor: number }[] }
  | { type: 'stockAdjust'; batchId: string; kind: StockAdjustmentKind; quantityDelta: number; reason: string }
  | { type: 'saleComplete'; kind: SaleKind; customerId?: string; customerName?: string; prescriptionId?: string; lines: SaleLineInput[]; discountMinor: number; payment: PaymentInput }
  | { type: 'saleHold'; kind: SaleKind; customerId?: string; customerName?: string; prescriptionId?: string; lines: SaleLineInput[]; discountMinor: number }
  | { type: 'saleSettle'; saleId: string; payment: PaymentInput }
  | { type: 'saleCancel'; saleId: string; reason: string }
  | { type: 'saleRefund'; saleId: string; amountMinor: number; reason: string; restock: boolean }
  | { type: 'dispensePrescription'; prescriptionId: string; lines: { productId: string; quantity: number; prescriptionLineId?: string }[]; bill: boolean }
  | { type: 'dispensingBill'; dispensingId: string }
  | { type: 'prescriptionCreate'; prescription: Omit<PharmacyPrescription, 'id' | 'version' | 'createdAt' | 'lines'> & { lines: Omit<PrescriptionLine, 'id'>[] } }
  | { type: 'syncConfigure'; url: string; deviceName: string; token?: string; clinicId?: string }
  | { type: 'syncDisable' }
  | { type: 'syncRequest' }
  | { type: 'syncResolve'; choice: SyncResolution['choice'] }
  | { type: 'syncSettled'; outcome: SyncOutcome<PharmacyState>; sent: PharmacyState }
  | { type: 'auditRecord'; action: string; entityType: string; entityId: string; summary: string }

const reject = (store: PharmacyStore, code: string, message: string, ports: ReducerPorts = defaultReducerPorts): PharmacyStore => ({
  ...store,
  session: { ...store.session, lastRejection: { code, message, at: ports.clock.now().toISOString() } },
})

/** One transition: the record and its audit event, never split. */
const commit = (store: PharmacyStore, data: PharmacyState, entry: { action: string; entityType: string; entityId: string; summary: string }, ports: ReducerPorts = defaultReducerPorts): PharmacyStore => {
  const event: AuditEvent = { id: ports.id.newId(), occurredAt: ports.clock.now().toISOString(), ...entry }
  return {
    ...store,
    session: { ...store.session, lastRejection: undefined, syncDirty: true },
    data: { ...data, audit: [event, ...data.audit] },
  }
}

/**
 * Once the pharmacy shares its document, a stock-consuming or
 * money-finalizing action needs the central authority. Drafts (a held bill)
 * stay available offline; this refuses only the final step.
 */
export interface SyncAuthorityRefusal {
  code: string
  message: string
}

/**
 * Why a finalizing action (settle, refund, dispense, receive, adjust) is
 * refused right now, or null when it may proceed: sync off, or the last sync
 * succeeded. Drafts (saleHold) never call this. Both apps' submit paths share
 * this matrix; the reducer enforces it.
 */
export const syncAuthorityRefusal = (session: Pick<PharmacySession, 'syncConfig' | 'syncStatus'>): SyncAuthorityRefusal | null => {
  const { syncConfig, syncStatus } = session
  if (!syncConfig || syncStatus === 'synced') return null
  if (syncStatus === 'pending' || syncStatus === 'syncing') return { code: 'sync.in_progress', message: 'Wait for the current sync to finish before changing shared stock.' }
  if (syncStatus === 'offline') return { code: 'sync.offline', message: 'This device is offline. Save the bill as a draft and settle it when the sync server is reachable.' }
  if (syncStatus === 'conflict') return { code: 'sync.conflict', message: 'Resolve the sync conflict before changing shared stock.' }
  if (syncStatus === 'revoked') return { code: 'sync.revoked', message: 'This device was revoked and can no longer change shared stock.' }
  return { code: 'sync.required', message: 'Sync with the pharmacy server before changing shared stock.' }
}

const requireSyncAuthority = (store: PharmacyStore, ports: ReducerPorts = defaultReducerPorts): PharmacyStore | null => {
  const refusal = syncAuthorityRefusal(store.session)
  return refusal ? reject(store, refusal.code, refusal.message, ports) : null
}

type Prepared<T> = { ok: true; value: T } | { ok: false; code: string; message: string }

interface PreparedSale {
  lines: SaleLine[]
  movements: StockMovement[]
  subtotalMinor: number
}

/**
 * Turns checkout lines into sale lines and ledger movements. Stock lines are
 * allocated first-expiry-first-out against the ledger *including* the lines
 * already prepared in this same transaction, so a cart holding the same
 * product twice can never oversell. Lines sourced from a dispensing consume
 * no stock: the dispensing already did.
 */
const prepareSale = (data: PharmacyState, inputs: SaleLineInput[], saleId: string, occurredAt: string, today: string, ports: ReducerPorts = defaultReducerPorts): Prepared<PreparedSale> => {
  const lines: SaleLine[] = []
  const movements: StockMovement[] = []
  let subtotalMinor = 0
  // The ledger, never a mutated copy of it: the stock index is cached per
  // array identity, so a transaction sees its own earlier lines through
  // `ledgerWith` instead of pushing into an array that was already indexed.
  let ledger = stockLedger(data.stockMovements)
  for (const input of inputs) {
    if (!Number.isFinite(input.quantity) || input.quantity <= 0) return { ok: false, code: 'sale.invalid_quantity', message: 'Every sale line needs a quantity above zero.' }
    if (!Number.isFinite(input.unitPriceMinor) || input.unitPriceMinor < 0) return { ok: false, code: 'sale.invalid_price', message: 'A sale price cannot be negative.' }
    const product = input.productId ? data.products.find((row) => row.id === input.productId) : undefined
    if (input.productId && !product) return { ok: false, code: 'product.not_found', message: 'One of the products no longer exists.' }
    const description = input.description.trim() || product?.name || ''
    if (!description) return { ok: false, code: 'sale.description_required', message: 'Every sale line needs a description.' }
    // A prescription-only medicine leaves the shelf through dispensing, not the counter.
    if (product?.requiresPrescription && input.sourceType !== 'dispensing') {
      return { ok: false, code: 'product.prescription_required', message: `${product.name} is dispensed on a prescription, not sold at the counter.` }
    }
    if (product && input.sourceType !== 'dispensing') {
      const allocation = allocateFromLedger(data.batches, ledger, product.id, input.quantity, today)
      if (allocation.shortfall > 0) {
        return { ok: false, code: 'stock.insufficient', message: `Only ${allocation.available} ${product.unit} of ${product.name} are available.` }
      }
      for (const part of allocation.allocations) {
        lines.push({ id: ports.id.newId(), productId: product.id, batchId: part.batchId, description, quantity: part.quantity, unitPriceMinor: input.unitPriceMinor, sourceType: input.sourceType, sourceId: input.sourceId })
        const movement: StockMovement = { id: ports.id.newId(), productId: product.id, batchId: part.batchId, type: 'retail_sale', quantityDelta: -part.quantity, occurredAt, sourceType: 'sale', sourceId: saleId, version: 1 }
        movements.push(movement)
        ledger = ledgerWith(ledger, [movement])
      }
    } else {
      lines.push({ id: ports.id.newId(), productId: input.productId, batchId: input.batchId, description, quantity: input.quantity, unitPriceMinor: input.unitPriceMinor, sourceType: input.sourceType, sourceId: input.sourceId })
    }
    subtotalMinor += Math.round(input.quantity * input.unitPriceMinor)
  }
  return { ok: true, value: { lines, movements, subtotalMinor } }
}

const validDiscount = (discountMinor: number, subtotalMinor: number): boolean => Number.isFinite(discountMinor) && discountMinor >= 0 && discountMinor <= subtotalMinor

const makePayment = (input: PaymentInput, totalMinor: number, at: string, ports: ReducerPorts = defaultReducerPorts): Payment => ({
  id: ports.id.newId(),
  method: input.method,
  amountMinor: input.amountMinor ?? totalMinor,
  paidAt: at,
  reference: input.reference?.trim() || undefined,
  status: 'confirmed',
})

const enabledMethods = (data: PharmacyState): readonly PaymentMethod[] => data.pharmacy.paymentMethods ?? PAYMENT_METHODS

const lineToInput = (line: SaleLine): SaleLineInput => ({
  productId: line.productId,
  batchId: line.batchId,
  description: line.description,
  quantity: line.quantity,
  unitPriceMinor: line.unitPriceMinor,
  sourceType: line.sourceType,
  sourceId: line.sourceId,
})

/** A bill for supplied items: the stock already moved at dispensing. */
const dispensingSale = (data: PharmacyState, dispensing: Dispensing, saleId: string, at: string, ports: ReducerPorts = defaultReducerPorts): Sale => {
  const productName = new Map(data.products.map((product) => [product.id, product.name]))
  const lines: SaleLine[] = dispensing.lines.map((line) => ({
    id: ports.id.newId(),
    productId: line.productId,
    batchId: line.batchId,
    description: productName.get(line.productId) ?? line.productId,
    quantity: line.quantity,
    unitPriceMinor: line.unitPriceMinor,
    sourceType: 'dispensing',
    sourceId: dispensing.id,
  }))
  return {
    id: saleId,
    number: nextSaleNumber(data.sales),
    kind: 'clinical',
    customerId: dispensing.customerId,
    prescriptionId: dispensing.prescriptionId,
    lines,
    discountMinor: 0,
    totalMinor: lines.reduce((total, line) => total + Math.round(line.quantity * line.unitPriceMinor), 0),
    status: 'open',
    payments: [],
    createdAt: at,
    version: 1,
  }
}

/**
 * The pharmacy reducer: every pharmacy invariant lives here, exactly as the
 * clinic's does in its own reducer. Disabled buttons are presentation only.
 */
export const pharmacyReducer = (store: PharmacyStore, action: PharmacyAction, ports: ReducerPorts = defaultReducerPorts): PharmacyStore => {
  const { data, session } = store
  const commitHere = (nextData: PharmacyState, entry: { action: string; entityType: string; entityId: string; summary: string }): PharmacyStore => commit(store, nextData, entry, ports)
  const rejectHere = (code: string, message: string): PharmacyStore => reject(store, code, message, ports)
  const prepareSaleHere = (saleData: PharmacyState, inputs: SaleLineInput[], saleId: string, occurredAt: string, today: string) => prepareSale(saleData, inputs, saleId, occurredAt, today, ports)
  const makePaymentHere = (input: PaymentInput, totalMinor: number, at: string): Payment => makePayment(input, totalMinor, at, ports)
  const dispensingSaleHere = (saleData: PharmacyState, dispensing: Dispensing, saleId: string, at: string): Sale => dispensingSale(saleData, dispensing, saleId, at, ports)

  if (action.type === 'session') {
    const keys = Object.keys(action.patch) as (keyof PharmacySession)[]
    if (keys.every((key) => session[key] === action.patch[key])) return store
    return { ...store, session: { ...session, ...action.patch } }
  }
  if (action.type === 'hydrate') {
    return {
      data: action.data,
      session: {
        ...session,
        saveStatus: 'idle',
        // Boot restores the connection and any change that never reached the server before the app closed.
        syncConfig: action.syncConfig === undefined ? session.syncConfig : action.syncConfig ?? undefined,
        syncDeviceId: action.deviceId ?? session.syncDeviceId,
        syncDirty: action.unsynced ?? session.syncDirty,
      },
    }
  }
  if (action.type === 'restore') {
    // A restored pharmacy document replaces everything on this device
    // (docs/BACKEND.md B1.1): the backup was verified before dispatch, and
    // the restore itself is recorded in the restored document's audit
    // trail, exactly like the clinic restore. Marked sync-dirty so the
    // restored records are pushed at the next sync, never reported
    // up-to-date against the replaced lineage.
    const event: AuditEvent = {
      id: ports.id.newId(),
      occurredAt: ports.clock.now().toISOString(),
      action: 'data.restore',
      entityType: 'pharmacy',
      entityId: action.data.pharmacy.id,
      summary: `Restored the pharmacy records (${action.data.products.length} products, ${action.data.sales.length} sales).`,
    }
    return {
      data: { ...action.data, audit: [event, ...action.data.audit] },
      session: { ...session, saveStatus: 'idle', lastRejection: undefined, syncDirty: true },
    }
  }
  if (action.type === 'pharmacyUpdate') {
    if (action.patch.paymentMethods !== undefined && action.patch.paymentMethods.length === 0) {
      return rejectHere('payment.methods_empty', 'Keep at least one payment method enabled.')
    }
    return commitHere({ ...data, pharmacy: { ...data.pharmacy, ...action.patch } }, {
      action: 'pharmacy.update',
      entityType: 'pharmacy',
      entityId: data.pharmacy.id,
      summary: 'Updated the pharmacy settings.',
    })
  }
  if (action.type === 'productCreate') {
    const name = action.product.name.trim()
    const sku = action.product.sku.trim()
    if (!name) return rejectHere('product.name_required', 'Give the product a name.')
    if (!sku) return rejectHere('product.sku_required', 'Give the product an SKU.')
    if (data.products.some((product) => product.sku.toLowerCase() === sku.toLowerCase())) {
      return rejectHere('product.duplicate_sku', `SKU ${sku} is already used by another product.`)
    }
    if ([action.product.purchasePriceMinor, action.product.sellingPriceMinor, action.product.minimumStock].some((value) => !Number.isFinite(value) || value < 0)) {
      return rejectHere('product.invalid_price', 'Prices and minimum stock cannot be negative.')
    }
    const product: Product = { ...action.product, id: action.product.id ?? ports.id.newId(), name, sku, version: 1 }
    return commitHere({ ...data, products: [product, ...data.products] }, {
      action: 'product.create',
      entityType: 'product',
      entityId: product.id,
      summary: `Added product ${product.name} (${product.sku}).`,
    })
  }
  if (action.type === 'productUpdate') {
    const target = data.products.find((product) => product.id === action.id)
    if (!target) return rejectHere('product.not_found', 'That product no longer exists.')
    const name = action.patch.name === undefined ? target.name : action.patch.name.trim()
    const sku = action.patch.sku === undefined ? target.sku : action.patch.sku.trim()
    if (!name) return rejectHere('product.name_required', 'Give the product a name.')
    if (!sku) return rejectHere('product.sku_required', 'Give the product an SKU.')
    if (data.products.some((product) => product.id !== action.id && product.sku.toLowerCase() === sku.toLowerCase())) {
      return rejectHere('product.duplicate_sku', `SKU ${sku} is already used by another product.`)
    }
    const amounts = [action.patch.purchasePriceMinor, action.patch.sellingPriceMinor, action.patch.minimumStock].filter((value): value is number => value !== undefined)
    if (amounts.some((value) => !Number.isFinite(value) || value < 0)) {
      return rejectHere('product.invalid_price', 'Prices and minimum stock cannot be negative.')
    }
    const products = data.products.map((product) =>
      product.id === action.id ? { ...product, ...action.patch, name, sku, id: product.id, version: product.version + 1 } : product,
    )
    return commitHere({ ...data, products }, {
      action: 'product.update',
      entityType: 'product',
      entityId: action.id,
      summary: `Updated product ${name}.`,
    })
  }
  if (action.type === 'supplierCreate') {
    const name = action.supplier.name.trim()
    if (!name) return rejectHere('supplier.name_required', 'Give the supplier a name.')
    if (data.suppliers.some((supplier) => supplier.name.toLowerCase() === name.toLowerCase())) {
      return rejectHere('supplier.duplicate_name', `${name} is already in the supplier list.`)
    }
    const supplier: Supplier = { ...action.supplier, id: action.supplier.id ?? ports.id.newId(), name, version: 1 }
    return commitHere({ ...data, suppliers: [supplier, ...data.suppliers] }, {
      action: 'supplier.create',
      entityType: 'supplier',
      entityId: supplier.id,
      summary: `Added supplier ${supplier.name}.`,
    })
  }
  if (action.type === 'supplierUpdate') {
    const target = data.suppliers.find((supplier) => supplier.id === action.id)
    if (!target) return rejectHere('supplier.not_found', 'That supplier no longer exists.')
    const name = action.patch.name === undefined ? target.name : action.patch.name.trim()
    if (!name) return rejectHere('supplier.name_required', 'Give the supplier a name.')
    if (data.suppliers.some((supplier) => supplier.id !== action.id && supplier.name.toLowerCase() === name.toLowerCase())) {
      return rejectHere('supplier.duplicate_name', `${name} is already in the supplier list.`)
    }
    const suppliers = data.suppliers.map((supplier) =>
      supplier.id === action.id ? { ...supplier, ...action.patch, name, id: supplier.id, version: supplier.version + 1 } : supplier,
    )
    return commitHere({ ...data, suppliers }, {
      action: 'supplier.update',
      entityType: 'supplier',
      entityId: action.id,
      summary: `Updated supplier ${name}.`,
    })
  }
  if (action.type === 'purchaseReceive') {
    const gate = requireSyncAuthority(store, ports)
    if (gate) return gate
    const supplier = data.suppliers.find((row) => row.id === action.supplierId)
    if (!supplier) return rejectHere('supplier.not_found', 'Choose a supplier before receiving stock.')
    const invoiceNumber = action.invoiceNumber.trim()
    if (!invoiceNumber) return rejectHere('purchase.invoice_required', 'Enter the supplier invoice number.')
    if (data.purchases.some((purchase) => purchase.supplierId === action.supplierId && purchase.invoiceNumber.toLowerCase() === invoiceNumber.toLowerCase())) {
      return rejectHere('purchase.duplicate_invoice', 'This supplier invoice was already received. Use a new invoice or check the purchase history.')
    }
    if (action.lines.length === 0) return rejectHere('purchase.empty', 'Add at least one product to receive.')
    const today = todayKey()
    for (const line of action.lines) {
      const product = data.products.find((row) => row.id === line.productId)
      if (!product) return rejectHere('product.not_found', 'One of the selected products no longer exists.')
      if (!Number.isFinite(line.quantity) || line.quantity <= 0) return rejectHere('purchase.invalid_quantity', `Enter a quantity above zero for ${product.name}.`)
      if (!Number.isFinite(line.unitCostMinor) || line.unitCostMinor < 0) return rejectHere('purchase.invalid_cost', `Enter a valid unit cost for ${product.name}.`)
      if (product.trackBatches && !line.batchNumber.trim()) return rejectHere('batch.number_required', `Enter the batch number for ${product.name}.`)
      if (product.trackExpiry && !line.expiryDate) return rejectHere('batch.expiry_required', `Enter the expiry month for ${product.name}.`)
      if (line.expiryDate !== undefined) {
        if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(line.expiryDate)) return rejectHere('batch.expiry_invalid', `Use a YYYY-MM expiry for ${product.name}.`)
        if (isExpired(line.expiryDate, today)) return rejectHere('batch.expired', `${product.name} expires before today and cannot be received into sellable stock.`)
      }
    }

    const purchaseId = ports.id.newId()
    const receivedAt = action.receivedAt ?? ports.clock.now().toISOString()
    const batches: Batch[] = [...data.batches]
    const movements: StockMovement[] = [...data.stockMovements]
    // Indexed once and advanced through `ledgerWith`: the stock index is
    // cached per array identity, so pushing into `movements` after indexing it
    // would leave a stale balance behind.
    let ledger = stockLedger(data.stockMovements)
    const lines: PurchaseLine[] = []
    let totalMinor = 0

    for (const line of action.lines) {
      const product = data.products.find((row) => row.id === line.productId)!
      const batchNumber = product.trackBatches ? line.batchNumber.trim() : 'N/A'
      const expiryDate = product.trackExpiry ? line.expiryDate : undefined
      const sameLot = (batch: Batch) =>
        batch.productId === line.productId && batch.batchNumber.toLowerCase() === batchNumber.toLowerCase()
      const conflict = batches.find((batch) => sameLot(batch) && (batch.expiryDate ?? '') !== (expiryDate ?? ''))
      if (conflict) {
        return rejectHere('batch.expiry_conflict', `Batch ${batchNumber} of ${product.name} already exists with a different expiry. Check the batch label.`)
      }
      let batch = batches.find(sameLot)
      if (!batch) {
        batch = { id: ports.id.newId(), productId: line.productId, batchNumber, expiryDate, receivedAt, unitCostMinor: line.unitCostMinor, purchaseId, version: 1 }
        batches.push(batch)
      } else {
        const remaining = ledger.byBatch.get(batch.id) ?? 0
        const weighted = Math.round((Math.max(0, remaining) * batch.unitCostMinor + line.quantity * line.unitCostMinor) / (Math.max(0, remaining) + line.quantity))
        const updated: Batch = { ...batch, unitCostMinor: weighted, version: batch.version + 1 }
        batches[batches.indexOf(batch)] = updated
        batch = updated
      }
      const movement: StockMovement = {
        id: ports.id.newId(),
        productId: line.productId,
        batchId: batch.id,
        type: 'purchase_received',
        quantityDelta: line.quantity,
        occurredAt: receivedAt,
        sourceType: 'purchase',
        sourceId: purchaseId,
        version: 1,
      }
      movements.push(movement)
      ledger = ledgerWith(ledger, [movement])
      lines.push({ id: ports.id.newId(), productId: line.productId, batchId: batch.id, quantity: line.quantity, unitCostMinor: line.unitCostMinor })
      totalMinor += Math.round(line.quantity * line.unitCostMinor)
    }

    const purchase: Purchase = { id: purchaseId, supplierId: action.supplierId, invoiceNumber, receivedAt, totalMinor, lines, version: 1 }
    return commitHere({ ...data, purchases: [purchase, ...data.purchases], batches, stockMovements: movements }, {
      action: 'purchase.receive',
      entityType: 'purchase',
      entityId: purchase.id,
      summary: `Received invoice ${invoiceNumber} from ${supplier.name} (${lines.length} lines).`,
    })
  }
  if (action.type === 'stockAdjust') {
    const gate = requireSyncAuthority(store, ports)
    if (gate) return gate
    if (!action.reason.trim()) return rejectHere('stock.reason_required', 'Give a reason for the stock adjustment.')
    if (!Number.isFinite(action.quantityDelta) || action.quantityDelta === 0) return rejectHere('stock.invalid_quantity', 'The adjustment must change the quantity.')
    const batch = data.batches.find((row) => row.id === action.batchId)
    if (!batch) return rejectHere('batch.not_found', 'That batch no longer exists.')
    const product = data.products.find((row) => row.id === batch.productId)
    if (!product) return rejectHere('product.not_found', 'That product no longer exists.')
    const remaining = batchRemaining(data.stockMovements, batch.id)
    if (remaining + action.quantityDelta < 0) {
      return rejectHere('stock.insufficient', `Only ${remaining} ${product.unit} remain in this batch.`)
    }
    const adjustmentId = ports.id.newId()
    const movement: StockMovement = {
      id: ports.id.newId(),
      productId: batch.productId,
      batchId: batch.id,
      type: action.kind,
      quantityDelta: action.quantityDelta,
      occurredAt: ports.clock.now().toISOString(),
      sourceType: 'adjustment',
      sourceId: adjustmentId,
      reason: action.reason.trim(),
      version: 1,
    }
    return commitHere({ ...data, stockMovements: [movement, ...data.stockMovements] }, {
      action: 'stock.adjust',
      entityType: 'stockMovement',
      entityId: adjustmentId,
      summary: `Adjusted ${product.name} by ${action.quantityDelta > 0 ? '+' : ''}${action.quantityDelta} ${product.unit} (${action.kind}): ${action.reason.trim()}.`,
    })
  }
  if (action.type === 'saleComplete') {
    const gate = requireSyncAuthority(store, ports)
    if (gate) return gate
    if (action.lines.length === 0) return rejectHere('sale.empty', 'Add at least one item to the sale.')
    const at = ports.clock.now().toISOString()
    const saleId = ports.id.newId()
    const prepared = prepareSaleHere(data, action.lines, saleId, at, todayKey())
    if (!prepared.ok) return rejectHere(prepared.code, prepared.message)
    const { lines, movements, subtotalMinor } = prepared.value
    if (!validDiscount(action.discountMinor, subtotalMinor)) return rejectHere('sale.invalid_discount', 'The discount must be between zero and the subtotal.')
    const totalMinor = subtotalMinor - action.discountMinor
    const payment = makePaymentHere(action.payment, totalMinor, at)
    if (payment.amountMinor !== totalMinor) return rejectHere('payment.amount_mismatch', 'The payment must match the bill total.')
    if (!enabledMethods(data).includes(action.payment.method)) return rejectHere('payment.method_disabled', 'That payment method is turned off in Settings.')
    const sale: Sale = {
      id: saleId,
      number: nextSaleNumber(data.sales),
      kind: action.kind,
      customerId: action.customerId,
      customerName: action.customerName?.trim() || undefined,
      prescriptionId: action.prescriptionId,
      lines,
      discountMinor: action.discountMinor,
      totalMinor,
      status: 'paid',
      payments: [payment],
      createdAt: at,
      closedAt: at,
      version: 1,
    }
    return commitHere({ ...data, sales: [sale, ...data.sales], stockMovements: [...movements, ...data.stockMovements] }, {
      action: 'sale.complete',
      entityType: 'sale',
      entityId: sale.id,
      summary: `Completed sale ${sale.number} (${sale.kind}) for ${totalMinor / 100} ${data.pharmacy.currency}.`,
    })
  }
  if (action.type === 'saleHold') {
    if (action.lines.length === 0) return rejectHere('sale.empty', 'Add at least one item to the bill.')
    const lines: SaleLine[] = []
    let subtotalMinor = 0
    for (const input of action.lines) {
      if (!Number.isFinite(input.quantity) || input.quantity <= 0) return rejectHere('sale.invalid_quantity', 'Every line needs a quantity above zero.')
      if (!Number.isFinite(input.unitPriceMinor) || input.unitPriceMinor < 0) return rejectHere('sale.invalid_price', 'A price cannot be negative.')
      const product = input.productId ? data.products.find((row) => row.id === input.productId) : undefined
      if (input.productId && !product) return rejectHere('product.not_found', 'One of the products no longer exists.')
      const description = input.description.trim() || product?.name || ''
      if (!description) return rejectHere('sale.description_required', 'Every line needs a description.')
      lines.push({ id: ports.id.newId(), productId: input.productId, batchId: input.batchId, description, quantity: input.quantity, unitPriceMinor: input.unitPriceMinor, sourceType: input.sourceType ?? 'manual', sourceId: input.sourceId })
      subtotalMinor += Math.round(input.quantity * input.unitPriceMinor)
    }
    if (!validDiscount(action.discountMinor, subtotalMinor)) return rejectHere('sale.invalid_discount', 'The discount must be between zero and the subtotal.')
    // A held bill reserves nothing: stock is allocated only when it is settled.
    const sale: Sale = {
      id: ports.id.newId(),
      number: nextSaleNumber(data.sales),
      kind: action.kind,
      customerId: action.customerId,
      customerName: action.customerName?.trim() || undefined,
      prescriptionId: action.prescriptionId,
      lines,
      discountMinor: action.discountMinor,
      totalMinor: subtotalMinor - action.discountMinor,
      status: 'open',
      payments: [],
      createdAt: ports.clock.now().toISOString(),
      version: 1,
    }
    return commitHere({ ...data, sales: [sale, ...data.sales] }, {
      action: 'sale.hold',
      entityType: 'sale',
      entityId: sale.id,
      summary: `Held bill ${sale.number}.`,
    })
  }
  if (action.type === 'saleSettle') {
    const gate = requireSyncAuthority(store, ports)
    if (gate) return gate
    const sale = data.sales.find((row) => row.id === action.saleId)
    if (!sale) return rejectHere('sale.not_found', 'That bill no longer exists.')
    if (sale.status !== 'open') return rejectHere('sale.not_open', 'Only an open bill can be settled; a paid sale is corrected with a refund.')
    const at = ports.clock.now().toISOString()
    const prepared = prepareSaleHere(data, sale.lines.map(lineToInput), sale.id, at, todayKey())
    if (!prepared.ok) return rejectHere(prepared.code, prepared.message)
    const payment = makePaymentHere(action.payment, sale.totalMinor, at)
    if (payment.amountMinor !== sale.totalMinor) return rejectHere('payment.amount_mismatch', 'The payment must match the bill total.')
    if (!enabledMethods(data).includes(action.payment.method)) return rejectHere('payment.method_disabled', 'That payment method is turned off in Settings.')
    const sales = data.sales.map((row) => (row.id === sale.id ? { ...row, lines: prepared.value.lines, status: 'paid' as const, payments: [payment], closedAt: at, version: row.version + 1 } : row))
    return commitHere({ ...data, sales, stockMovements: [...prepared.value.movements, ...data.stockMovements] }, {
      action: 'sale.settle',
      entityType: 'sale',
      entityId: sale.id,
      summary: `Settled bill ${sale.number} for ${sale.totalMinor / 100} ${data.pharmacy.currency}.`,
    })
  }
  if (action.type === 'saleCancel') {
    const sale = data.sales.find((row) => row.id === action.saleId)
    if (!sale) return rejectHere('sale.not_found', 'That bill no longer exists.')
    if (sale.status !== 'open') return rejectHere('sale.not_open', 'Only an open bill can be cancelled; refund a paid sale instead.')
    if (!action.reason.trim()) return rejectHere('sale.reason_required', 'Give a reason for cancelling the bill.')
    const sales = data.sales.map((row) => (row.id === sale.id ? { ...row, status: 'voided' as const, version: row.version + 1 } : row))
    return commitHere({ ...data, sales }, {
      action: 'sale.cancel',
      entityType: 'sale',
      entityId: sale.id,
      summary: `Voided bill ${sale.number}: ${action.reason.trim()}.`,
    })
  }
  if (action.type === 'saleRefund') {
    const gate = requireSyncAuthority(store, ports)
    if (gate) return gate
    const sale = data.sales.find((row) => row.id === action.saleId)
    if (!sale) return rejectHere('sale.not_found', 'That sale no longer exists.')
    if (sale.status !== 'paid') return rejectHere('refund.sale_not_paid', 'Only a paid sale can be refunded.')
    const reason = action.reason.trim()
    if (!reason) return rejectHere('refund.reason_required', 'Give a reason for the refund.')
    const already = saleRefundedMinor(data.refunds, sale.id)
    const remaining = sale.totalMinor - already
    if (!Number.isFinite(action.amountMinor) || action.amountMinor <= 0 || action.amountMinor > remaining) {
      return rejectHere('refund.invalid_amount', `Refund between 0 and ${remaining / 100} ${data.pharmacy.currency}.`)
    }
    const full = action.amountMinor === remaining
    // Returning stock is tied to one full refund of the whole sale: a second
    // full refund after a partial one would put the same items back twice.
    if (action.restock && (!full || already > 0)) {
      return rejectHere('refund.restock_full_only', 'Stock can only be returned once, with a single full refund of the sale.')
    }
    const at = ports.clock.now().toISOString()
    const refund: Refund = { id: ports.id.newId(), saleId: sale.id, amountMinor: action.amountMinor, reason, restocked: action.restock, refundedAt: at, version: 1 }
    const movements: StockMovement[] = action.restock
      ? sale.lines.flatMap((line) =>
          line.batchId && line.productId
            ? [{ id: ports.id.newId(), productId: line.productId, batchId: line.batchId, type: 'customer_return' as const, quantityDelta: line.quantity, occurredAt: at, sourceType: 'refund' as const, sourceId: refund.id, reason, version: 1 }]
            : [],
        )
      : []
    return commitHere({ ...data, refunds: [refund, ...data.refunds], stockMovements: [...movements, ...data.stockMovements] }, {
      action: 'sale.refund',
      entityType: 'sale',
      entityId: sale.id,
      summary: `Refunded ${action.amountMinor / 100} ${data.pharmacy.currency} on ${sale.number}${action.restock ? ' and returned the stock' : ''}: ${reason}.`,
    })
  }
  if (action.type === 'dispensePrescription') {
    const gate = requireSyncAuthority(store, ports)
    if (gate) return gate
    const prescription = data.prescriptions.find((row) => row.id === action.prescriptionId)
    if (!prescription) return rejectHere('prescription.not_found', 'That prescription no longer exists.')
    if (action.lines.length === 0) return rejectHere('dispensing.empty', 'Choose at least one item to dispense.')
    const at = ports.clock.now().toISOString()
    const today = todayKey()
    const dispensingId = ports.id.newId()
    const dispensingLines: DispensingLine[] = []
    const movements: StockMovement[] = []
    let ledger = stockLedger(data.stockMovements)
    for (const line of action.lines) {
      const product = data.products.find((row) => row.id === line.productId)
      if (!product) return rejectHere('product.not_found', 'One of the products no longer exists.')
      if (!Number.isFinite(line.quantity) || line.quantity <= 0) return rejectHere('dispensing.invalid_quantity', `Enter a quantity above zero for ${product.name}.`)
      if (line.prescriptionLineId) {
        const prescribedLine = prescription.lines.find((row) => row.id === line.prescriptionLineId)
        if (!prescribedLine) return rejectHere('prescription.line_not_found', 'One of the prescription items no longer exists.')
        const prescribed = Number.parseFloat(prescribedLine.quantity ?? '')
        if (Number.isFinite(prescribed) && prescribed > 0) {
          const already = data.dispensings.reduce((total, dispensing) => total + dispensing.lines.filter((row) => row.prescriptionLineId === line.prescriptionLineId).reduce((sum, row) => sum + row.quantity, 0), 0)
            + dispensingLines.filter((row) => row.prescriptionLineId === line.prescriptionLineId).reduce((sum, row) => sum + row.quantity, 0)
          if (already + line.quantity > prescribed) {
            return rejectHere('prescription.over_dispense', `Only ${Math.max(0, prescribed - already)} ${product.unit} remain to dispense for ${product.name} on this prescription.`)
          }
        }
      }
      const allocation = allocateFromLedger(data.batches, ledger, product.id, line.quantity, today)
      if (allocation.shortfall > 0) return rejectHere('stock.insufficient', `Only ${allocation.available} ${product.unit} of ${product.name} are available.`)
      for (const part of allocation.allocations) {
        dispensingLines.push({ id: ports.id.newId(), productId: product.id, batchId: part.batchId, quantity: part.quantity, unitPriceMinor: product.sellingPriceMinor, prescriptionLineId: line.prescriptionLineId })
        const movement: StockMovement = { id: ports.id.newId(), productId: product.id, batchId: part.batchId, type: 'clinical_dispensing', quantityDelta: -part.quantity, occurredAt: at, sourceType: 'dispensing', sourceId: dispensingId, version: 1 }
        movements.push(movement)
        ledger = ledgerWith(ledger, [movement])
      }
    }
    let dispensing: Dispensing = { id: dispensingId, prescriptionId: prescription.id, customerId: prescription.customerId, lines: dispensingLines, dispensedAt: at, version: 1 }
    let sales = data.sales
    if (action.bill) {
      const saleId = ports.id.newId()
      const sale = dispensingSaleHere(data, dispensing, saleId, at)
      dispensing = { ...dispensing, saleId }
      sales = [sale, ...sales]
    }
    return commitHere({ ...data, dispensings: [dispensing, ...data.dispensings], stockMovements: [...movements, ...data.stockMovements], sales }, {
      action: 'dispensing.record',
      entityType: 'dispensing',
      entityId: dispensingId,
      summary: `Dispensed ${dispensingLines.length} line(s) for ${prescription.patientName}${action.bill ? ' and opened a bill' : ''}.`,
    })
  }
  if (action.type === 'dispensingBill') {
    const dispensing = data.dispensings.find((row) => row.id === action.dispensingId)
    if (!dispensing) return rejectHere('dispensing.not_found', 'That dispensing no longer exists.')
    if (dispensing.saleId) return rejectHere('dispensing.already_billed', 'This dispensing is already on a bill.')
    const saleId = ports.id.newId()
    const sale = dispensingSaleHere(data, dispensing, saleId, ports.clock.now().toISOString())
    const dispensings = data.dispensings.map((row) => (row.id === dispensing.id ? { ...row, saleId, version: row.version + 1 } : row))
    return commitHere({ ...data, sales: [sale, ...data.sales], dispensings }, {
      action: 'dispensing.bill',
      entityType: 'dispensing',
      entityId: dispensing.id,
      summary: `Billed dispensing ${dispensing.id} as ${sale.number}.`,
    })
  }
  if (action.type === 'prescriptionCreate') {
    const patientName = action.prescription.patientName.trim()
    if (!patientName) return rejectHere('prescription.patient_required', 'Enter the patient name on the prescription.')
    const lines: PrescriptionLine[] = []
    for (const line of action.prescription.lines) {
      const medication = line.medication.trim()
      if (medication) lines.push({ ...line, id: ports.id.newId(), medication })
    }
    if (lines.length === 0) return rejectHere('prescription.lines_required', 'Add at least one medication.')
    const prescription: PharmacyPrescription = {
      ...action.prescription,
      id: ports.id.newId(),
      patientName,
      lines,
      createdAt: ports.clock.now().toISOString(),
      version: 1,
    }
    return commitHere({ ...data, prescriptions: [prescription, ...data.prescriptions] }, {
      action: 'prescription.create',
      entityType: 'prescription',
      entityId: prescription.id,
      summary: `Recorded a prescription for ${patientName} (${lines.length} lines).`,
    })
  }
  if (action.type === 'syncConfigure') {
    const url = action.url.trim()
    if (!/^https?:\/\/\S+$/i.test(url)) {
      return rejectHere('sync.invalid_url', 'Enter the sync server address starting with http:// or https://.')
    }
    // Connecting always uploads the local document; editing an existing
    // connection (a renamed device, a new token) changes no record. Pointing
    // at a different server/clinic forgets the old server's acknowledgement
    // (BUG-12, pharmacy parity with the clinic store).
    const clinicId = action.clinicId?.trim() || undefined
    const connectionChanged = !session.syncConfig || session.syncConfig.url !== url || session.syncConfig.clinicId !== clinicId
    return {
      ...store,
      session: {
        ...session,
        syncConfig: { url, token: action.token?.trim() || undefined, deviceName: action.deviceName.trim() || 'This device', clinicId },
        syncStatus: 'pending',
        syncDirty: connectionChanged ? true : session.syncDirty,
        serverVersion: connectionChanged ? undefined : session.serverVersion,
        syncedAt: connectionChanged ? undefined : session.syncedAt,
        syncConflict: undefined,
        syncError: undefined,
        lastRejection: undefined,
      },
    }
  }
  if (action.type === 'syncDisable') {
    // Turning sync off removes only the connection; every record stays on this device.
    return { ...store, session: { ...session, syncConfig: undefined, syncStatus: 'disabled', syncConflict: undefined, syncError: undefined } }
  }
  if (action.type === 'syncRequest') {
    if (!session.syncConfig || session.syncStatus === 'revoked') return store
    return { ...store, session: { ...session, syncStatus: 'pending' } }
  }
  if (action.type === 'syncResolve') {
    if (!session.syncConflict) return rejectHere('sync.no_conflict', 'There is no sync conflict to resolve.')
    return {
      ...store,
      session: {
        ...session,
        syncConflict: undefined,
        syncStatus: 'pending',
        syncResolution: { choice: action.choice, version: session.syncConflict.version },
        // Keeping the local copy is a deliberate overwrite, so it must have something to push.
        syncDirty: action.choice === 'local',
      },
    }
  }
  if (action.type === 'syncSettled') {
    const { outcome } = action
    // An edit made while the cycle was running is never acknowledged by it.
    const stale = data !== action.sent
    const settled: PharmacySession = { ...session, syncResolution: undefined, syncError: undefined, syncConflict: undefined }
    if (outcome.type === 'pulled') {
      // The server's copy is adopted only over a document that stayed still;
      // otherwise the pending edit is pushed against the old version and the
      // server answers with a conflict the user can see.
      if (stale) return { ...store, session: { ...settled, syncStatus: 'pending' } }
      return {
        data: outcome.document,
        session: { ...settled, saveStatus: 'idle', syncStatus: 'synced', serverVersion: outcome.version, syncedAt: ports.clock.now().toISOString(), syncDirty: false },
      }
    }
    if (outcome.type === 'pushed') {
      return {
        ...store,
        session: {
          ...settled,
          syncStatus: stale ? 'pending' : 'synced',
          serverVersion: outcome.version,
          syncedAt: ports.clock.now().toISOString(),
          // Whatever was edited after the push started is still unacknowledged.
          syncDirty: stale,
        },
      }
    }
    if (outcome.type === 'up-to-date') {
      return { ...store, session: { ...settled, syncStatus: 'synced', serverVersion: outcome.version, syncedAt: ports.clock.now().toISOString() } }
    }
    if (outcome.type === 'conflict') {
      return { ...store, session: { ...session, syncStatus: 'conflict', syncConflict: { version: outcome.version, document: outcome.document } } }
    }
    if (outcome.type === 'revoked') return { ...store, session: { ...settled, syncStatus: 'revoked' } }
    if (outcome.type === 'network') return { ...store, session: { ...settled, syncStatus: outcome.online ? 'failed' : 'offline' } }
    return { ...store, session: { ...settled, syncStatus: 'failed', syncError: outcome.message } }
  }
  if (action.type === 'auditRecord') {
    return commitHere(data, action)
  }
  return store
}
