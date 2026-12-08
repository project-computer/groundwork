import { createContext, useContext, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react'
import { initialDocument, loadState, parseClinicState, saveState } from '@/shared/api/persistence'
import {
  createBackup,
  databaseStatus,
  inspectSnapshot,
  listSnapshots,
  missingAttachmentFiles,
  pickBackup,
  readBackupManifest,
  restoreBackup,
  restoreSnapshot,
  type BackupManifest,
  type DatabaseStatus,
  type RestoreOutcome,
  type SnapshotSummary,
} from '@/shared/api/backup'
import { listDevices, loadSyncConfig, loadSyncMeta, registerDevice, revokeDevice, saveSyncConfig, saveSyncMeta, type SyncConfig, type SyncDevice, type SyncMeta } from '@/shared/api/sync'
import { formatMrn, todayKey } from '@/shared/lib/format'
import type { Appointment, AppointmentStatus, Attachment, AuditEvent, Batch, ClinicState, Dispensing, DispensingLine, Owner, Patient, Payment, PaymentMethod, Product, Purchase, PurchaseLine, Refund, Sale, SaleKind, SaleLine, StockMovement, StockMovementType, Supplier, Visit } from '@/shared/domain/types'
import { PAYMENT_METHODS, newVisit } from '@/shared/domain/types'
import { CLINIC_STATE_COLLECTIONS } from '@/shared/domain/types'
import { allocateFromLedger, batchRemaining, isExpired, ledgerWith, stockLedger } from '@/shared/domain/pharmacy'
import { nextSaleNumber, saleRefundedMinor } from '@/shared/domain/billing'
import { normalizeDate, normalizeSex, normalizeSpecies, type ImportReport, type ImportRow, type ImportSkipped } from '@/shared/domain/import'
import { sha256Hex } from '@/shared/lib/hash'
import { decodeText } from '@/shared/lib/import/decode'
import { parseSpreadsheet } from '@/shared/lib/import/spreadsheet'
import { runSync, type SyncOutcome, type SyncResolution, type SyncStatus } from './sync'

/**
 * Domain + orchestration: every mutation flows through the reducer, and the
 * whole document is persisted atomically after each change (SQLite on the
 * desktop, localStorage on the web). The UI never writes state, SQL or files
 * directly — it dispatches, and the store reports save state honestly
 * (draft → saving → saved / failed) so the clinic always knows whether their
 * work is on disk.
 *
 * Sync follows the same rule: when a sync server is configured,
 * each saved change is pushed as one whole document and other devices'
 * changes are pulled into the reducer through `hydrate`-style transitions.
 * The sync status is reported as honestly as the save status — a local save
 * is never shown as "synced".
 */

export type View = 'patients' | 'visits' | 'appointments' | 'pharmacy' | 'settings'

/** Why the reducer refused an action (ADR-0015). Ephemeral UI feedback. */
interface Rejection {
  /** Stable machine identifier, e.g. 'visit.finalized_readonly'. */
  code: string
  /** Human-readable explanation a banner can show directly. */
  message: string
  at: string
}

/** Honest persistence states surfaced in the shell (design-plan §7). */
type SaveStatus = 'idle' | 'saving' | 'saved' | 'failed'

/** Another device's copy that conflicted with this device's unsynced edits. */
interface SyncConflict {
  version: number
  /** Null when the conflicting copy itself could not be fetched. */
  document: ClinicState | null
}

/** Ephemeral UI/session state; never persisted as part of the document. */
export interface Session {
  view: View
  /** Patient profile currently open. */
  patientId?: string
  /** Clinical encounter currently open. */
  visitId?: string
  /** The active tab on the patient profile. */
  profileTab?: 'overview' | 'history' | 'files'
  saveStatus: SaveStatus
  savedAt?: string
  saveError?: string
  /** Why the last refused dispatch happened; cleared on the next success. */
  lastRejection?: Rejection
  /** What the last import did, shown by the import panel. */
  lastImport?: ImportReport
  /** Server connection; undefined while sync is off. */
  syncConfig?: SyncConfig
  /** This installation's id, as it appears in the server's device list. */
  syncDeviceId?: string
  syncStatus: SyncStatus
  syncedAt?: string
  /** The server version this device last matched. */
  serverVersion?: number
  syncError?: string
  syncConflict?: SyncConflict
  /** The user's pending answer to a conflict; consumed by the next sync cycle. */
  syncResolution?: SyncResolution
  /** A local change has not been acknowledged by the sync server yet. */
  syncDirty: boolean
}

/** One reducer step: the clinic document plus its session. */
export interface Store {
  data: ClinicState
  session: Session
}

export const initialSession: Session = { view: 'patients', saveStatus: 'idle', syncStatus: 'disabled', syncDirty: false }

const uid = () => crypto.randomUUID()
const now = () => new Date().toISOString()

/** `2026-12-07T10:30:00…` → `2026-12-07 10:30`, for audit summaries. */
const stamp = (iso: string) => iso.slice(0, 16).replace('T', ' ')

/** Applies a patch to one appointment and bumps its version. */
const patchAppointment = (data: ClinicState, id: string, patch: Partial<Appointment>): ClinicState => ({
  ...data,
  appointments: data.appointments.map((appointment) =>
    appointment.id === id ? { ...appointment, ...patch, version: appointment.version + 1 } : appointment,
  ),
})

/** Product fields the UI supplies; the store owns id and version. */
type ProductDraft = Omit<Product, 'id' | 'version'> & { id?: string }

/** Supplier fields the UI supplies; the store owns id and version. */
type SupplierDraft = Omit<Supplier, 'id' | 'version'> & { id?: string }

/** One line of a supplier delivery, before the store creates the batch. */
interface ReceiveLineInput {
  productId: string
  batchNumber: string
  expiryDate?: string
  quantity: number
  unitCostMinor: number
}

/** Reasons an operator can record against a manual stock movement. */
export type StockAdjustmentKind = Extract<StockMovementType, 'stock_count' | 'damaged' | 'expired' | 'supplier_return' | 'internal_consumption'>

/** One line as the checkout screen builds it, before the ledger allocates batches. */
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

export type Action =
  | { type: 'session'; patch: Partial<Session> }
  | { type: 'hydrate'; data: ClinicState; syncConfig?: SyncConfig | null; unsynced?: boolean; deviceId?: string }
  | { type: 'restore'; data: ClinicState }
  | { type: 'clinicUpdate'; patch: Partial<Omit<ClinicState['clinic'], 'id'>> }
  | { type: 'ownerCreate'; owner: Omit<Owner, 'version'> }
  | { type: 'patientCreate'; ownerId: string; patient: Omit<Patient, 'id' | 'ownerId' | 'mrn' | 'version'> & { id?: string; mrn?: string } }
  | { type: 'patientUpdate'; id: string; patch: Partial<Omit<Patient, 'id' | 'mrn' | 'ownerId'>> }
  | { type: 'bookAppointment'; appointment: Omit<Appointment, 'id' | 'version' | 'status'> }
  | { type: 'rescheduleAppointment'; id: string; startsAt: string; durationMin?: number }
  | { type: 'setAppointmentStatus'; id: string; status: AppointmentStatus }
  | { type: 'walkIn'; patientId: string; reason: string }
  | { type: 'startEncounter'; appointmentId: string }
  | { type: 'visitStart'; visit: Visit }
  | { type: 'visitPatch'; visitId: string; patch: Partial<Omit<Visit, 'id' | 'patientId' | 'openedAt' | 'version'>> }
  | { type: 'visitDiscard'; visitId: string }
  | { type: 'attachmentAdd'; attachment: Attachment }
  | { type: 'attachmentRemove'; id: string }
  | { type: 'productCreate'; product: ProductDraft }
  | { type: 'productUpdate'; id: string; patch: Partial<Omit<Product, 'id' | 'version'>> }
  | { type: 'supplierCreate'; supplier: SupplierDraft }
  | { type: 'supplierUpdate'; id: string; patch: Partial<Omit<Supplier, 'id' | 'version'>> }
  | { type: 'purchaseReceive'; supplierId: string; invoiceNumber: string; receivedAt?: string; lines: ReceiveLineInput[] }
  | { type: 'stockAdjust'; batchId: string; kind: StockAdjustmentKind; quantityDelta: number; reason: string }
  | { type: 'saleComplete'; kind: SaleKind; customerName?: string; patientId?: string; visitId?: string; lines: SaleLineInput[]; discountMinor: number; payment: PaymentInput }
  | { type: 'saleHold'; kind: SaleKind; customerName?: string; patientId?: string; visitId?: string; lines: SaleLineInput[]; discountMinor: number }
  | { type: 'saleSettle'; saleId: string; payment: PaymentInput }
  | { type: 'saleCancel'; saleId: string; reason: string }
  | { type: 'saleRefund'; saleId: string; amountMinor: number; reason: string; restock: boolean }
  | { type: 'dispenseVisit'; visitId: string; lines: { productId: string; quantity: number; prescriptionItemId?: string }[]; bill: boolean }
  | { type: 'dispensingBill'; dispensingId: string }
  | { type: 'syncConfigure'; url: string; deviceName: string; token?: string; clinicId?: string }
  | { type: 'syncDisable' }
  | { type: 'syncRequest' }
  | { type: 'syncResolve'; choice: SyncResolution['choice'] }
  | { type: 'syncSettled'; outcome: SyncOutcome; sent: ClinicState }
  | { type: 'importRows'; rows: ImportRow[]; source?: string; sourceHash?: string }
  | { type: 'importDocument'; document: unknown; source?: string; sourceHash?: string }
  | { type: 'auditRecord'; action: string; entityType: string; entityId: string; summary: string }

/**
 * Records a refused action in state (ADR-0015) — the UI can always explain a
 * no-op. Cleared by the next successful commit; never audited.
 */
const reject = (store: Store, code: string, message: string): Store => ({
  ...store,
  session: { ...store.session, lastRejection: { code, message, at: now() } },
})

/**
 * Once a clinic shares its document, a stock-consuming or money-finalizing
 * action needs the central authority. Drafts (a held bill) stay available
 * offline; this refuses only the final step, with the reason.
 */
const requireSyncAuthority = (store: Store): Store | null => {
  const { syncConfig, syncStatus } = store.session
  if (!syncConfig || syncStatus === 'synced') return null
  if (syncStatus === 'pending' || syncStatus === 'syncing') return reject(store, 'sync.in_progress', 'Wait for the current sync to finish before changing shared stock.')
  if (syncStatus === 'offline') return reject(store, 'sync.offline', 'This device is offline. Save the bill as a draft and settle it when the sync server is reachable.')
  if (syncStatus === 'conflict') return reject(store, 'sync.conflict', 'Resolve the sync conflict before changing shared stock.')
  if (syncStatus === 'revoked') return reject(store, 'sync.revoked', 'This device was revoked and can no longer change shared stock.')
  return reject(store, 'sync.required', 'Sync with the clinic server before changing shared stock.')
}

/**
 * Every business mutation passes through here so the record change and its
 * audit event land in the same state transition — the in-memory equivalent
 * of a single SQLite transaction. A successful commit clears any pending
 * rejection.
 */
const commit = (store: Store, data: ClinicState, entry: { action: string; entityType: string; entityId: string; summary: string }): Store => {
  const event: AuditEvent = { id: uid(), occurredAt: now(), ...entry }
  return {
    ...store,
    // Every committed change is an edit the server has not acknowledged yet.
    session: { ...store.session, lastRejection: undefined, syncDirty: true },
    data: { ...data, audit: [event, ...data.audit] },
  }
}

/** Highest MRN sequence for the current year, so callers can keep counting. */
const maxMrnSequence = (patients: Patient[]): number => {
  const prefix = `PT-${new Date().getFullYear()}-`
  return patients.reduce((sequence, patient) => {
    if (!patient.mrn?.startsWith(prefix)) return sequence
    const tail = Number(patient.mrn.slice(prefix.length))
    return Number.isFinite(tail) ? Math.max(sequence, tail) : sequence
  }, 0)
}

/** Next MRN sequence for the current year: highest existing + 1. */
const nextMrn = (patients: Patient[]): string => formatMrn(maxMrnSequence(patients) + 1)

const mapVisit = (data: ClinicState, id: string, fn: (visit: Visit) => Visit): ClinicState => ({
  ...data,
  visits: data.visits.map((visit) => (visit.id === id ? { ...fn(visit), version: visit.version + 1 } : visit)),
})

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
const prepareSale = (data: ClinicState, inputs: SaleLineInput[], saleId: string, occurredAt: string, today: string): Prepared<PreparedSale> => {
  const lines: SaleLine[] = []
  const movements: StockMovement[] = []
  let subtotalMinor = 0
  // One ledger index for the transaction; each line allocates against the
  // stock its earlier lines have already taken (same cart, same product).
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
      const taken: StockMovement[] = []
      for (const part of allocation.allocations) {
        lines.push({ id: uid(), productId: product.id, batchId: part.batchId, description, quantity: part.quantity, unitPriceMinor: input.unitPriceMinor, sourceType: input.sourceType, sourceId: input.sourceId })
        taken.push({ id: uid(), productId: product.id, batchId: part.batchId, type: 'retail_sale', quantityDelta: -part.quantity, occurredAt, sourceType: 'sale', sourceId: saleId, version: 1 })
      }
      movements.push(...taken)
      ledger = ledgerWith(ledger, taken)
    } else {
      lines.push({ id: uid(), productId: input.productId, batchId: input.batchId, description, quantity: input.quantity, unitPriceMinor: input.unitPriceMinor, sourceType: input.sourceType, sourceId: input.sourceId })
    }
    subtotalMinor += Math.round(input.quantity * input.unitPriceMinor)
  }
  return { ok: true, value: { lines, movements, subtotalMinor } }
}

const validDiscount = (discountMinor: number, subtotalMinor: number): boolean => Number.isFinite(discountMinor) && discountMinor >= 0 && discountMinor <= subtotalMinor

const makePayment = (input: PaymentInput, totalMinor: number, at: string): Payment => ({
  id: uid(),
  method: input.method,
  amountMinor: input.amountMinor ?? totalMinor,
  paidAt: at,
  reference: input.reference?.trim() || undefined,
  status: 'confirmed',
})

const lineToInput = (line: SaleLine): SaleLineInput => ({
  productId: line.productId,
  batchId: line.batchId,
  description: line.description,
  quantity: line.quantity,
  unitPriceMinor: line.unitPriceMinor,
  sourceType: line.sourceType,
  sourceId: line.sourceId,
})

/** A clinical bill built from supplied items: the stock already moved at dispensing. */
const dispensingSale = (data: ClinicState, dispensing: Dispensing, saleId: string, at: string): Sale => {
  const productName = new Map(data.products.map((product) => [product.id, product.name]))
  const lines: SaleLine[] = dispensing.lines.map((line) => ({
    id: uid(),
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
    patientId: dispensing.patientId,
    visitId: dispensing.visitId,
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
 * The reducer is the only writer of the clinic document and the place where
 * every invariant lives: encounters stay editable, MRNs are unique per year,
 * appointments move through their lifecycle. Disabled buttons are
 * presentation only; enforcement happens here and is explained via
 * `lastRejection`.
 */
export const reducer = (store: Store, action: Action): Store => {
  const { data, session } = store

  if (action.type === 'session') {
    // Patching with the current values must not mark the store dirty — the
    // save effect keys off state changes.
    const keys = Object.keys(action.patch) as (keyof Session)[]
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
    // A restored document replaces everything on this device (docs/BACKEND.md
    // B1.1): the backup was verified before dispatch, and the restore itself
    // is recorded in the restored document's audit trail. Open views reset
    // because their ids may no longer exist.
    const event: AuditEvent = {
      id: uid(),
      occurredAt: now(),
      action: 'data.restore',
      entityType: 'clinic',
      entityId: action.data.clinic.id,
      summary: `Restored the clinic records (${action.data.patients.length} patients, ${action.data.visits.length} visits).`,
    }
    return {
      data: { ...action.data, audit: [event, ...action.data.audit] },
      session: { ...session, view: 'patients', patientId: undefined, visitId: undefined, profileTab: undefined, saveStatus: 'idle', lastRejection: undefined },
    }
  }
  if (action.type === 'importRows') {
    // One audited transition for the whole file (docs/BACKEND.md B2): the
    // reducer owns owner matching, patient dedupe and MRN sequencing, so a
    // crash can never leave half a clinic imported.
    const owners = [...data.owners]
    const patients = [...data.patients]
    const visits = [...data.visits]
    let sequence = maxMrnSequence(patients)
    const report: ImportReport = { ownersAdded: 0, patientsAdded: 0, patientsSkipped: 0, visitsAdded: 0, recordsKept: 0, skipped: [] }
    for (const row of action.rows) {
      const ownerName = row.ownerName.trim()
      const phone = row.ownerPhone.trim()
      const owner = owners.find((candidate) =>
        phone ? candidate.phone === phone : candidate.name.toLowerCase() === ownerName.toLowerCase(),
      )
      let ownerId: string
      if (owner) {
        ownerId = owner.id
      } else {
        const created: Owner = { id: uid(), name: ownerName, phone, email: row.ownerEmail, address: row.ownerAddress, version: 1 }
        owners.push(created)
        ownerId = created.id
        report.ownersAdded += 1
      }
      const name = row.patientName.trim()
      const existing = patients.find((patient) =>
        row.microchip ? patient.microchip === row.microchip : patient.ownerId === ownerId && patient.name.toLowerCase() === name.toLowerCase(),
      )
      let patientId: string
      if (existing) {
        patientId = existing.id
        report.patientsSkipped += 1
      } else {
        const created: Patient = {
          id: uid(),
          ownerId,
          mrn: formatMrn(++sequence),
          name,
          species: normalizeSpecies(row.species),
          breed: row.breed?.trim() ?? '',
          sex: normalizeSex(row.sex),
          birthDate: normalizeDate(row.birthDate)?.slice(0, 10) ?? '',
          weightKg: row.weightKg,
          microchip: row.microchip,
          allergies: [],
          medicalAlerts: [],
          version: 1,
        }
        patients.push(created)
        patientId = created.id
        report.patientsAdded += 1
      }
      const note = row.visitNote?.trim()
      if (note) {
        const openedAt = normalizeDate(row.visitAt)
        if (!openedAt) {
          report.skipped.push({ line: row.line, reason: 'visit.date_invalid' })
        } else {
          const visit = newVisit(uid(), patientId, openedAt)
          visit.cc = note
          visits.push(visit)
          report.visitsAdded += 1
        }
      }
    }
    const committed = commit(store, { ...data, owners, patients, visits }, {
      action: 'clinic.import',
      entityType: 'clinic',
      entityId: data.clinic.id,
      summary: `Imported ${report.patientsAdded} patients and ${report.visitsAdded} visits from ${action.source ?? 'a spreadsheet'}${action.sourceHash ? ` (${action.sourceHash.slice(0, 8)})` : ''}.`,
    })
    return { ...committed, session: { ...committed.session, lastImport: report } }
  }
  if (action.type === 'importDocument') {
    const incoming = parseClinicState(action.document)
    if (!incoming) return reject(store, 'import.invalid_document', 'That file is not a VetCare clinic document.')
    // Merge by id over every collection, so a new collection imports without
    // touching this code: anything that exists here stays as it is locally,
    // and the clinic identity is never overwritten by a file.
    const merged: ClinicState = { ...data }
    let kept = 0
    for (const key of CLINIC_STATE_COLLECTIONS) {
      const local = data[key] as Array<{ id: string }>
      const remote = incoming[key] as Array<{ id: string }>
      const ids = new Set(local.map((record) => record.id))
      const added = remote.filter((record) => !ids.has(record.id))
      kept += remote.length - added.length
      ;(merged as unknown as Record<string, Array<{ id: string }>>)[key] = [...local, ...added]
    }
    // MRNs stay unique: an added patient whose MRN already exists is renumbered.
    const seen = new Set<string>()
    let sequence = maxMrnSequence(merged.patients)
    merged.patients = merged.patients.map((patient) => {
      if (!seen.has(patient.mrn)) {
        seen.add(patient.mrn)
        return patient
      }
      const mrn = formatMrn(++sequence)
      seen.add(mrn)
      return { ...patient, mrn }
    })
    const report: ImportReport = {
      ownersAdded: merged.owners.length - data.owners.length,
      patientsAdded: merged.patients.length - data.patients.length,
      patientsSkipped: 0,
      visitsAdded: merged.visits.length - data.visits.length,
      recordsKept: kept,
      skipped: [],
    }
    const committed = commit(store, merged, {
      action: 'clinic.import',
      entityType: 'clinic',
      entityId: data.clinic.id,
      summary: `Merged ${report.patientsAdded} patients and ${report.visitsAdded} visits from ${action.source ?? 'a file'}${action.sourceHash ? ` (${action.sourceHash.slice(0, 8)})` : ''}; ${kept} records already existed and were kept.`,
    })
    return { ...committed, session: { ...committed.session, lastImport: report } }
  }
  if (action.type === 'clinicUpdate') {
    if (action.patch.paymentMethods !== undefined && action.patch.paymentMethods.length === 0) {
      return reject(store, 'payment.methods_empty', 'Keep at least one payment method enabled.')
    }
    return commit(store, { ...data, clinic: { ...data.clinic, ...action.patch } }, {
      action: 'clinic.update',
      entityType: 'clinic',
      entityId: data.clinic.id,
      summary: 'Updated the clinic profile.',
    })  }
  if (action.type === 'ownerCreate') {
    const owner: Owner = { ...action.owner, version: 1 }
    return commit(store, { ...data, owners: [...data.owners, owner] }, {
      action: 'owner.create',
      entityType: 'owner',
      entityId: owner.id,
      summary: `Registered owner ${owner.name}.`,
    })
  }
  if (action.type === 'patientCreate') {
    if (!data.owners.some((owner) => owner.id === action.ownerId)) {
      return reject(store, 'owner.not_found', 'That owner no longer exists — register the owner again.')
    }
    const patient: Patient = {
      ...action.patient,
      id: action.patient.id ?? uid(),
      ownerId: action.ownerId,
      mrn: action.patient.mrn ?? nextMrn(data.patients),
      allergies: action.patient.allergies ?? [],
      medicalAlerts: action.patient.medicalAlerts ?? [],
      version: 1,
    }
    return commit(store, { ...data, patients: [...data.patients, patient] }, {
      action: 'patient.create',
      entityType: 'patient',
      entityId: patient.id,
      summary: `Registered patient ${patient.name} (${patient.mrn}).`,
    })
  }
  if (action.type === 'patientUpdate') {
    const target = data.patients.find((patient) => patient.id === action.id)
    if (!target) return reject(store, 'patient.not_found', 'That patient no longer exists.')
    const patients = data.patients.map((patient) => (patient.id === action.id ? { ...patient, ...action.patch, version: patient.version + 1 } : patient))
    return commit(store, { ...data, patients }, {
      action: 'patient.update',
      entityType: 'patient',
      entityId: action.id,
      summary: `Updated patient ${target.name}.`,
    })
  }
  if (action.type === 'bookAppointment') {
    if (!data.patients.some((patient) => patient.id === action.appointment.patientId)) {
      return reject(store, 'patient.not_found', 'That patient no longer exists — the appointment cannot be booked.')
    }
    const appointment: Appointment = { ...action.appointment, id: uid(), status: 'booked', version: 1 }
    return commit(store, { ...data, appointments: [...data.appointments, appointment] }, {
      action: 'appointment.book',
      entityType: 'appointment',
      entityId: appointment.id,
      summary: `Booked ${stamp(action.appointment.startsAt)} — ${action.appointment.reason || 'consultation'}.`,
    })
  }
  if (action.type === 'rescheduleAppointment') {
    const target = data.appointments.find((appointment) => appointment.id === action.id)
    if (!target) return reject(store, 'appointment.not_found', 'That appointment no longer exists.')
    if (target.status === 'completed' || target.status === 'cancelled' || target.status === 'no_show') {
      return reject(store, 'appointment.not_reschedulable', `A ${target.status.replace('_', ' ')} appointment cannot be rescheduled.`)
    }
    const appointments = patchAppointment(data, action.id, {
      startsAt: action.startsAt,
      durationMin: action.durationMin ?? target.durationMin,
    })
    return commit(store, appointments, {
      action: 'appointment.reschedule',
      entityType: 'appointment',
      entityId: action.id,
      summary: `Rescheduled to ${stamp(action.startsAt)}.`,
    })
  }
  if (action.type === 'setAppointmentStatus') {
    const target = data.appointments.find((appointment) => appointment.id === action.id)
    if (!target) return reject(store, 'appointment.not_found', 'That appointment no longer exists.')
    const appointments = patchAppointment(data, action.id, { status: action.status })
    return commit(store, appointments, {
      action: 'appointment.status',
      entityType: 'appointment',
      entityId: action.id,
      summary: `Appointment ${stamp(target.startsAt)} → ${action.status.replace('_', ' ')}.`,
    })
  }
  if (action.type === 'walkIn') {
    if (!data.patients.some((patient) => patient.id === action.patientId)) {
      return reject(store, 'patient.not_found', 'That patient no longer exists — the walk-in cannot be added.')
    }
    const appointment: Appointment = {
      id: uid(),
      patientId: action.patientId,
      startsAt: now(),
      durationMin: 30,
      reason: action.reason || 'Walk-in',
      vetName: '',
      status: 'checked_in',
      version: 1,
    }
    return commit(store, { ...data, appointments: [...data.appointments, appointment] }, {
      action: 'appointment.walk_in',
      entityType: 'appointment',
      entityId: appointment.id,
      summary: `Walk-in added to the waiting queue.`,
    })
  }
  if (action.type === 'startEncounter') {
    const appointment = data.appointments.find((a) => a.id === action.appointmentId)
    if (!appointment) return reject(store, 'appointment.not_found', 'That appointment no longer exists.')
    if (appointment.status !== 'booked' && appointment.status !== 'checked_in') {
      return reject(store, 'appointment.not_startable', 'Only booked or checked-in appointments can start a visit.')
    }
    const patient = data.patients.find((p) => p.id === appointment.patientId)
    if (!patient) return reject(store, 'patient.not_found', 'That patient no longer exists — the visit cannot start.')
    const visit = newVisit(uid(), patient.id, now())
    visit.appointmentId = appointment.id
    const nextData: ClinicState = {
      ...patchAppointment(data, appointment.id, { status: 'in_consult' }),
      visits: [visit, ...data.visits],
    }
    const committed = commit(store, nextData, {
      action: 'visit.start',
      entityType: 'visit',
      entityId: visit.id,
      summary: `Opened a visit for ${patient.name} (from the appointment).`,
    })
    // The encounter opens immediately: the calendar's Start button lands the
    // clinic straight in the encounter page.
    return { ...committed, session: { ...committed.session, view: 'visits', visitId: visit.id } }
  }
  if (action.type === 'visitStart') {
    if (!data.patients.some((patient) => patient.id === action.visit.patientId)) {
      return reject(store, 'patient.not_found', 'That patient no longer exists — the visit cannot start.')
    }
    return commit(store, { ...data, visits: [action.visit, ...data.visits] }, {
      action: 'visit.start',
      entityType: 'visit',
      entityId: action.visit.id,
      summary: 'Opened a new visit.',
    })
  }
  if (action.type === 'visitPatch') {
    const visit = data.visits.find((v) => v.id === action.visitId)
    if (!visit) return reject(store, 'visit.not_found', 'That visit no longer exists.')
    // Encounters stay editable — corrections happen in place. Draft section
    // edits are not audited (every keystroke would flood the trail);
    // visit.start is the recorded event.
    return { ...store, session: { ...store.session, lastRejection: undefined, syncDirty: true }, data: mapVisit(data, action.visitId, (v) => ({ ...v, ...action.patch })) }
  }
  if (action.type === 'visitDiscard') {
    const visit = data.visits.find((v) => v.id === action.visitId)
    if (!visit) return reject(store, 'visit.not_found', 'That visit no longer exists.')
    return commit(
      store,
      {
        ...data,
        visits: data.visits.filter((v) => v.id !== action.visitId),
        attachments: data.attachments.filter((a) => a.visitId !== action.visitId),
        // A discarded encounter sends its patient back to the waiting queue.
        appointments: visit.appointmentId
          ? data.appointments.map((a) => (a.id === visit.appointmentId && a.status === 'in_consult' ? { ...a, status: 'checked_in', version: a.version + 1 } : a))
          : data.appointments,
      },
      { action: 'visit.discard', entityType: 'visit', entityId: action.visitId, summary: 'Discarded a visit.' },
    )
  }
  if (action.type === 'attachmentAdd') {
    if (!data.patients.some((patient) => patient.id === action.attachment.patientId)) {
      return reject(store, 'patient.not_found', 'That patient no longer exists — the attachment was not saved.')
    }
    // The same photo retried (identical content hash) never duplicates.
    if (action.attachment.contentHash && data.attachments.some((a) => a.contentHash === action.attachment.contentHash && a.patientId === action.attachment.patientId)) {
      return reject(store, 'attachment.duplicate', 'This exact file is already attached to this patient — nothing was duplicated.')
    }
    return commit(store, { ...data, attachments: [...data.attachments, action.attachment] }, {
      action: 'attachment.add',
      entityType: 'attachment',
      entityId: action.attachment.id,
      summary: `Attached ${action.attachment.kind} "${action.attachment.caption || 'untitled'}".`,
    })
  }
  if (action.type === 'attachmentRemove') {
    const attachment = data.attachments.find((a) => a.id === action.id)
    if (!attachment) return reject(store, 'attachment.not_found', 'That attachment no longer exists.')
    return commit(store, { ...data, attachments: data.attachments.filter((a) => a.id !== action.id) }, {
      action: 'attachment.remove',
      entityType: 'attachment',
      entityId: action.id,
      summary: `Removed attachment "${attachment.caption || 'untitled'}".`,
    })
  }
  if (action.type === 'productCreate') {
    const name = action.product.name.trim()
    const sku = action.product.sku.trim()
    if (!name) return reject(store, 'product.name_required', 'Give the product a name.')
    if (!sku) return reject(store, 'product.sku_required', 'Give the product an SKU.')
    if (data.products.some((product) => product.sku.toLowerCase() === sku.toLowerCase())) {
      return reject(store, 'product.duplicate_sku', `SKU ${sku} is already used by another product.`)
    }
    if ([action.product.purchasePriceMinor, action.product.sellingPriceMinor, action.product.minimumStock].some((value) => !Number.isFinite(value) || value < 0)) {
      return reject(store, 'product.invalid_price', 'Prices and minimum stock cannot be negative.')
    }
    const product: Product = { ...action.product, id: action.product.id ?? uid(), name, sku, version: 1 }
    return commit(store, { ...data, products: [product, ...data.products] }, {
      action: 'product.create',
      entityType: 'product',
      entityId: product.id,
      summary: `Added product ${product.name} (${product.sku}).`,
    })
  }
  if (action.type === 'productUpdate') {
    const target = data.products.find((product) => product.id === action.id)
    if (!target) return reject(store, 'product.not_found', 'That product no longer exists.')
    const name = action.patch.name === undefined ? target.name : action.patch.name.trim()
    const sku = action.patch.sku === undefined ? target.sku : action.patch.sku.trim()
    if (!name) return reject(store, 'product.name_required', 'Give the product a name.')
    if (!sku) return reject(store, 'product.sku_required', 'Give the product an SKU.')
    if (data.products.some((product) => product.id !== action.id && product.sku.toLowerCase() === sku.toLowerCase())) {
      return reject(store, 'product.duplicate_sku', `SKU ${sku} is already used by another product.`)
    }
    const amounts = [action.patch.purchasePriceMinor, action.patch.sellingPriceMinor, action.patch.minimumStock].filter((value): value is number => value !== undefined)
    if (amounts.some((value) => !Number.isFinite(value) || value < 0)) {
      return reject(store, 'product.invalid_price', 'Prices and minimum stock cannot be negative.')
    }
    const products = data.products.map((product) =>
      product.id === action.id ? { ...product, ...action.patch, name, sku, id: product.id, version: product.version + 1 } : product,
    )
    return commit(store, { ...data, products }, {
      action: 'product.update',
      entityType: 'product',
      entityId: action.id,
      summary: `Updated product ${name}.`,
    })
  }
  if (action.type === 'supplierCreate') {
    const name = action.supplier.name.trim()
    if (!name) return reject(store, 'supplier.name_required', 'Give the supplier a name.')
    if (data.suppliers.some((supplier) => supplier.name.toLowerCase() === name.toLowerCase())) {
      return reject(store, 'supplier.duplicate_name', `${name} is already in the supplier list.`)
    }
    const supplier: Supplier = { ...action.supplier, id: action.supplier.id ?? uid(), name, version: 1 }
    return commit(store, { ...data, suppliers: [supplier, ...data.suppliers] }, {
      action: 'supplier.create',
      entityType: 'supplier',
      entityId: supplier.id,
      summary: `Added supplier ${supplier.name}.`,
    })
  }
  if (action.type === 'supplierUpdate') {
    const target = data.suppliers.find((supplier) => supplier.id === action.id)
    if (!target) return reject(store, 'supplier.not_found', 'That supplier no longer exists.')
    const name = action.patch.name === undefined ? target.name : action.patch.name.trim()
    if (!name) return reject(store, 'supplier.name_required', 'Give the supplier a name.')
    if (data.suppliers.some((supplier) => supplier.id !== action.id && supplier.name.toLowerCase() === name.toLowerCase())) {
      return reject(store, 'supplier.duplicate_name', `${name} is already in the supplier list.`)
    }
    const suppliers = data.suppliers.map((supplier) =>
      supplier.id === action.id ? { ...supplier, ...action.patch, name, id: supplier.id, version: supplier.version + 1 } : supplier,
    )
    return commit(store, { ...data, suppliers }, {
      action: 'supplier.update',
      entityType: 'supplier',
      entityId: action.id,
      summary: `Updated supplier ${name}.`,
    })
  }
  if (action.type === 'purchaseReceive') {
    const gate = requireSyncAuthority(store)
    if (gate) return gate
    const supplier = data.suppliers.find((row) => row.id === action.supplierId)
    if (!supplier) return reject(store, 'supplier.not_found', 'Choose a supplier before receiving stock.')
    const invoiceNumber = action.invoiceNumber.trim()
    if (!invoiceNumber) return reject(store, 'purchase.invoice_required', 'Enter the supplier invoice number.')
    if (data.purchases.some((purchase) => purchase.supplierId === action.supplierId && purchase.invoiceNumber.toLowerCase() === invoiceNumber.toLowerCase())) {
      return reject(store, 'purchase.duplicate_invoice', 'This supplier invoice was already received. Use a new invoice or check the purchase history.')
    }
    if (action.lines.length === 0) return reject(store, 'purchase.empty', 'Add at least one product to receive.')
    const today = todayKey()
    for (const line of action.lines) {
      const product = data.products.find((row) => row.id === line.productId)
      if (!product) return reject(store, 'product.not_found', 'One of the selected products no longer exists.')
      if (!Number.isFinite(line.quantity) || line.quantity <= 0) return reject(store, 'purchase.invalid_quantity', `Enter a quantity above zero for ${product.name}.`)
      if (!Number.isFinite(line.unitCostMinor) || line.unitCostMinor < 0) return reject(store, 'purchase.invalid_cost', `Enter a valid unit cost for ${product.name}.`)
      if (product.trackBatches && !line.batchNumber.trim()) return reject(store, 'batch.number_required', `Enter the batch number for ${product.name}.`)
      if (product.trackExpiry && !line.expiryDate) return reject(store, 'batch.expiry_required', `Enter the expiry month for ${product.name}.`)
      if (line.expiryDate !== undefined) {
        if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(line.expiryDate)) return reject(store, 'batch.expiry_invalid', `Use a YYYY-MM expiry for ${product.name}.`)
        if (isExpired(line.expiryDate, today)) return reject(store, 'batch.expired', `${product.name} expires before today and cannot be received into sellable stock.`)
      }
    }

    const purchaseId = uid()
    const receivedAt = action.receivedAt ?? now()
    const batches: Batch[] = [...data.batches]
    // Only this purchase's own movements accumulate in `movements`; the
    // working ledger carries the running stock, so a repeated lot merges at
    // the cost of what is actually on the shelf.
    const movements: StockMovement[] = []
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
        return reject(store, 'batch.expiry_conflict', `Batch ${batchNumber} of ${product.name} already exists with a different expiry. Check the batch label.`)
      }
      let batch = batches.find(sameLot)
      if (!batch) {
        batch = { id: uid(), productId: line.productId, batchNumber, expiryDate, receivedAt, unitCostMinor: line.unitCostMinor, purchaseId, version: 1 }
        batches.push(batch)
      } else {
        // Merge into the same lot: the batch keeps a weighted-average cost so
        // stock valuation stays correct across deliveries at different prices.
        const remaining = ledger.byBatch.get(batch.id) ?? 0
        const weighted = Math.round((Math.max(0, remaining) * batch.unitCostMinor + line.quantity * line.unitCostMinor) / (Math.max(0, remaining) + line.quantity))
        const updated: Batch = { ...batch, unitCostMinor: weighted, version: batch.version + 1 }
        batches[batches.indexOf(batch)] = updated
        batch = updated
      }
      const movement: StockMovement = {
        id: uid(),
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
      lines.push({ id: uid(), productId: line.productId, batchId: batch.id, quantity: line.quantity, unitCostMinor: line.unitCostMinor })
      totalMinor += Math.round(line.quantity * line.unitCostMinor)
    }

    const purchase: Purchase = { id: purchaseId, supplierId: action.supplierId, invoiceNumber, receivedAt, totalMinor, lines, version: 1 }
    return commit(store, { ...data, purchases: [purchase, ...data.purchases], batches, stockMovements: [...movements, ...data.stockMovements] }, {
      action: 'purchase.receive',
      entityType: 'purchase',
      entityId: purchase.id,
      summary: `Received invoice ${invoiceNumber} from ${supplier.name} (${lines.length} lines).`,
    })
  }
  if (action.type === 'stockAdjust') {
    const gate = requireSyncAuthority(store)
    if (gate) return gate
    if (!action.reason.trim()) return reject(store, 'stock.reason_required', 'Give a reason for the stock adjustment.')
    if (!Number.isFinite(action.quantityDelta) || action.quantityDelta === 0) return reject(store, 'stock.invalid_quantity', 'The adjustment must change the quantity.')
    const batch = data.batches.find((row) => row.id === action.batchId)
    if (!batch) return reject(store, 'batch.not_found', 'That batch no longer exists.')
    const product = data.products.find((row) => row.id === batch.productId)
    if (!product) return reject(store, 'product.not_found', 'That product no longer exists.')
    const remaining = batchRemaining(data.stockMovements, batch.id)
    if (remaining + action.quantityDelta < 0) {
      return reject(store, 'stock.insufficient', `Only ${remaining} ${product.unit} remain in this batch.`)
    }
    const adjustmentId = uid()
    const movement: StockMovement = {
      id: uid(),
      productId: batch.productId,
      batchId: batch.id,
      type: action.kind,
      quantityDelta: action.quantityDelta,
      occurredAt: now(),
      sourceType: 'adjustment',
      sourceId: adjustmentId,
      reason: action.reason.trim(),
      version: 1,
    }
    return commit(store, { ...data, stockMovements: [movement, ...data.stockMovements] }, {
      action: 'stock.adjust',
      entityType: 'stockMovement',
      entityId: adjustmentId,
      summary: `Adjusted ${product.name} by ${action.quantityDelta > 0 ? '+' : ''}${action.quantityDelta} ${product.unit} (${action.kind}): ${action.reason.trim()}.`,
    })
  }
  if (action.type === 'saleComplete') {
    const gate = requireSyncAuthority(store)
    if (gate) return gate
    if (action.lines.length === 0) return reject(store, 'sale.empty', 'Add at least one item to the sale.')
    const at = now()
    const saleId = uid()
    const prepared = prepareSale(data, action.lines, saleId, at, todayKey())
    if (!prepared.ok) return reject(store, prepared.code, prepared.message)
    const { lines, movements, subtotalMinor } = prepared.value
    if (!validDiscount(action.discountMinor, subtotalMinor)) return reject(store, 'sale.invalid_discount', 'The discount must be between zero and the subtotal.')
    const totalMinor = subtotalMinor - action.discountMinor
    const payment = makePayment(action.payment, totalMinor, at)
    if (payment.amountMinor !== totalMinor) return reject(store, 'payment.amount_mismatch', 'The payment must match the bill total.')
    if (!(data.clinic.paymentMethods ?? PAYMENT_METHODS).includes(action.payment.method)) {
      return reject(store, 'payment.method_disabled', 'That payment method is turned off in Settings.')
    }
    const sale: Sale = {
      id: saleId,
      number: nextSaleNumber(data.sales),
      kind: action.kind,
      customerName: action.customerName?.trim() || undefined,
      patientId: action.patientId,
      visitId: action.visitId,
      lines,
      discountMinor: action.discountMinor,
      totalMinor,
      status: 'paid',
      payments: [payment],
      createdAt: at,
      closedAt: at,
      version: 1,
    }
    return commit(store, { ...data, sales: [sale, ...data.sales], stockMovements: [...movements, ...data.stockMovements] }, {
      action: 'sale.complete',
      entityType: 'sale',
      entityId: sale.id,
      summary: `Completed sale ${sale.number} (${sale.kind}) for ${totalMinor / 100} ${data.clinic.currency}.`,
    })
  }
  if (action.type === 'saleHold') {
    if (action.lines.length === 0) return reject(store, 'sale.empty', 'Add at least one item to the bill.')
    const lines: SaleLine[] = []
    let subtotalMinor = 0
    for (const input of action.lines) {
      if (!Number.isFinite(input.quantity) || input.quantity <= 0) return reject(store, 'sale.invalid_quantity', 'Every line needs a quantity above zero.')
      if (!Number.isFinite(input.unitPriceMinor) || input.unitPriceMinor < 0) return reject(store, 'sale.invalid_price', 'A price cannot be negative.')
      const product = input.productId ? data.products.find((row) => row.id === input.productId) : undefined
      if (input.productId && !product) return reject(store, 'product.not_found', 'One of the products no longer exists.')
      const description = input.description.trim() || product?.name || ''
      if (!description) return reject(store, 'sale.description_required', 'Every line needs a description.')
      lines.push({ id: uid(), productId: input.productId, batchId: input.batchId, description, quantity: input.quantity, unitPriceMinor: input.unitPriceMinor, sourceType: input.sourceType ?? 'manual', sourceId: input.sourceId })
      subtotalMinor += Math.round(input.quantity * input.unitPriceMinor)
    }
    if (!validDiscount(action.discountMinor, subtotalMinor)) return reject(store, 'sale.invalid_discount', 'The discount must be between zero and the subtotal.')
    // A held bill reserves nothing: stock is allocated only when it is settled.
    const sale: Sale = {
      id: uid(),
      number: nextSaleNumber(data.sales),
      kind: action.kind,
      customerName: action.customerName?.trim() || undefined,
      patientId: action.patientId,
      visitId: action.visitId,
      lines,
      discountMinor: action.discountMinor,
      totalMinor: subtotalMinor - action.discountMinor,
      status: 'open',
      payments: [],
      createdAt: now(),
      version: 1,
    }
    return commit(store, { ...data, sales: [sale, ...data.sales] }, {
      action: 'sale.hold',
      entityType: 'sale',
      entityId: sale.id,
      summary: `Held bill ${sale.number}.`,
    })
  }
  if (action.type === 'saleSettle') {
    const gate = requireSyncAuthority(store)
    if (gate) return gate
    const sale = data.sales.find((row) => row.id === action.saleId)
    if (!sale) return reject(store, 'sale.not_found', 'That bill no longer exists.')
    if (sale.status !== 'open') return reject(store, 'sale.not_open', 'Only an open bill can be settled; a paid sale is corrected with a refund.')
    const at = now()
    const prepared = prepareSale(data, sale.lines.map(lineToInput), sale.id, at, todayKey())
    if (!prepared.ok) return reject(store, prepared.code, prepared.message)
    const payment = makePayment(action.payment, sale.totalMinor, at)
    if (payment.amountMinor !== sale.totalMinor) return reject(store, 'payment.amount_mismatch', 'The payment must match the bill total.')
    if (!(data.clinic.paymentMethods ?? PAYMENT_METHODS).includes(action.payment.method)) {
      return reject(store, 'payment.method_disabled', 'That payment method is turned off in Settings.')
    }
    const sales = data.sales.map((row) => (row.id === sale.id ? { ...row, lines: prepared.value.lines, status: 'paid' as const, payments: [payment], closedAt: at, version: row.version + 1 } : row))
    return commit(store, { ...data, sales, stockMovements: [...prepared.value.movements, ...data.stockMovements] }, {
      action: 'sale.settle',
      entityType: 'sale',
      entityId: sale.id,
      summary: `Settled bill ${sale.number} for ${sale.totalMinor / 100} ${data.clinic.currency}.`,
    })
  }
  if (action.type === 'saleCancel') {
    const sale = data.sales.find((row) => row.id === action.saleId)
    if (!sale) return reject(store, 'sale.not_found', 'That bill no longer exists.')
    if (sale.status !== 'open') return reject(store, 'sale.not_open', 'Only an open bill can be cancelled; refund a paid sale instead.')
    if (!action.reason.trim()) return reject(store, 'sale.reason_required', 'Give a reason for cancelling the bill.')
    // Nothing is deleted: the bill stays readable as voided.
    const sales = data.sales.map((row) => (row.id === sale.id ? { ...row, status: 'voided' as const, version: row.version + 1 } : row))
    return commit(store, { ...data, sales }, {
      action: 'sale.cancel',
      entityType: 'sale',
      entityId: sale.id,
      summary: `Voided bill ${sale.number}: ${action.reason.trim()}.`,
    })
  }
  if (action.type === 'saleRefund') {
    const gate = requireSyncAuthority(store)
    if (gate) return gate
    const sale = data.sales.find((row) => row.id === action.saleId)
    if (!sale) return reject(store, 'sale.not_found', 'That sale no longer exists.')
    if (sale.status !== 'paid') return reject(store, 'refund.sale_not_paid', 'Only a paid sale can be refunded.')
    const reason = action.reason.trim()
    if (!reason) return reject(store, 'refund.reason_required', 'Give a reason for the refund.')
    const already = saleRefundedMinor(data.refunds, sale.id)
    const remaining = sale.totalMinor - already
    if (!Number.isFinite(action.amountMinor) || action.amountMinor <= 0 || action.amountMinor > remaining) {
      return reject(store, 'refund.invalid_amount', `Refund between 0 and ${remaining / 100} ${data.clinic.currency}.`)
    }
    const full = action.amountMinor === remaining
    // Returning stock is tied to one full refund of the whole sale: a second
    // full refund after a partial one would put the same items back twice.
    if (action.restock && (!full || already > 0)) {
      return reject(store, 'refund.restock_full_only', 'Stock can only be returned once, with a single full refund of the sale.')
    }
    const at = now()
    const refund: Refund = { id: uid(), saleId: sale.id, amountMinor: action.amountMinor, reason, restocked: action.restock, refundedAt: at, version: 1 }
    // Money back and stock back are separate decisions: restocking is the
    // explicit second choice, and only a full refund may return the items.
    const movements: StockMovement[] = action.restock
      ? sale.lines.flatMap((line) =>
          line.batchId && line.productId
            ? [{ id: uid(), productId: line.productId, batchId: line.batchId, type: 'customer_return' as const, quantityDelta: line.quantity, occurredAt: at, sourceType: 'refund' as const, sourceId: refund.id, reason, version: 1 }]
            : [],
        )
      : []
    return commit(store, { ...data, refunds: [refund, ...data.refunds], stockMovements: [...movements, ...data.stockMovements] }, {
      action: 'sale.refund',
      entityType: 'sale',
      entityId: sale.id,
      summary: `Refunded ${action.amountMinor / 100} ${data.clinic.currency} on ${sale.number}${action.restock ? ' and returned the stock' : ''}: ${reason}.`,
    })
  }
  if (action.type === 'dispenseVisit') {
    const gate = requireSyncAuthority(store)
    if (gate) return gate
    const visit = data.visits.find((row) => row.id === action.visitId)
    if (!visit) return reject(store, 'visit.not_found', 'That visit no longer exists.')
    if (action.lines.length === 0) return reject(store, 'dispensing.empty', 'Choose at least one item to dispense.')
    const at = now()
    const today = todayKey()
    const dispensingId = uid()
    const dispensingLines: DispensingLine[] = []
    const movements: StockMovement[] = []
    let ledger = stockLedger(data.stockMovements)
    for (const line of action.lines) {
      const product = data.products.find((row) => row.id === line.productId)
      if (!product) return reject(store, 'product.not_found', 'One of the products no longer exists.')
      if (!Number.isFinite(line.quantity) || line.quantity <= 0) return reject(store, 'dispensing.invalid_quantity', `Enter a quantity above zero for ${product.name}.`)
      const allocation = allocateFromLedger(data.batches, ledger, product.id, line.quantity, today)
      if (allocation.shortfall > 0) return reject(store, 'stock.insufficient', `Only ${allocation.available} ${product.unit} of ${product.name} are available.`)
      const taken: StockMovement[] = []
      for (const part of allocation.allocations) {
        dispensingLines.push({ id: uid(), productId: product.id, batchId: part.batchId, quantity: part.quantity, unitPriceMinor: product.sellingPriceMinor, prescriptionItemId: line.prescriptionItemId })
        taken.push({ id: uid(), productId: product.id, batchId: part.batchId, type: 'clinical_dispensing', quantityDelta: -part.quantity, occurredAt: at, sourceType: 'dispensing', sourceId: dispensingId, version: 1 })
      }
      movements.push(...taken)
      ledger = ledgerWith(ledger, taken)
    }
    let dispensing: Dispensing = { id: dispensingId, visitId: visit.id, patientId: visit.patientId, lines: dispensingLines, dispensedAt: at, version: 1 }
    let sales = data.sales
    if (action.bill) {
      const saleId = uid()
      const sale = dispensingSale(data, dispensing, saleId, at)
      dispensing = { ...dispensing, saleId }
      sales = [sale, ...sales]
    }
    return commit(store, { ...data, dispensings: [dispensing, ...data.dispensings], stockMovements: [...movements, ...data.stockMovements], sales }, {
      action: 'dispensing.record',
      entityType: 'dispensing',
      entityId: dispensingId,
      summary: `Dispensed ${dispensingLines.length} line(s) for visit ${visit.id}${action.bill ? ' and opened a bill' : ''}.`,
    })
  }
  if (action.type === 'dispensingBill') {
    const dispensing = data.dispensings.find((row) => row.id === action.dispensingId)
    if (!dispensing) return reject(store, 'dispensing.not_found', 'That dispensing no longer exists.')
    if (dispensing.saleId) return reject(store, 'dispensing.already_billed', 'This dispensing is already on a bill.')
    const saleId = uid()
    const sale = dispensingSale(data, dispensing, saleId, now())
    const dispensings = data.dispensings.map((row) => (row.id === dispensing.id ? { ...row, saleId, version: row.version + 1 } : row))
    return commit(store, { ...data, sales: [sale, ...data.sales], dispensings }, {
      action: 'dispensing.bill',
      entityType: 'dispensing',
      entityId: dispensing.id,
      summary: `Billed dispensing ${dispensing.id} as ${sale.number}.`,
    })
  }
  if (action.type === 'syncConfigure') {
    const url = action.url.trim()
    if (!/^https?:\/\/\S+$/i.test(url)) {
      return reject(store, 'sync.invalid_url', 'Enter the sync server address starting with http:// or https://.')
    }
    // Connecting always uploads the local document, even when this device has
    // made no edit yet: the server may be empty, or hold another device's copy
    // (which arrives as a conflict rather than a silent overwrite). Editing an
    // existing connection — a renamed device, a new token — changes nothing
    // in the document, so it does not mark the document dirty.
    return {
      ...store,
      session: {
        ...session,
        syncConfig: { url, token: action.token?.trim() || undefined, deviceName: action.deviceName.trim() || 'This device', clinicId: action.clinicId?.trim() || undefined },
        syncStatus: 'pending',
        syncDirty: session.syncConfig ? session.syncDirty : true,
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
    // A revoked device is refused by the server until an administrator acts;
    // retrying on every trigger would only repeat the refusal.
    if (!session.syncConfig || session.syncStatus === 'revoked') return store
    return { ...store, session: { ...session, syncStatus: 'pending' } }
  }
  if (action.type === 'syncResolve') {
    if (!session.syncConflict) return reject(store, 'sync.no_conflict', 'There is no sync conflict to resolve.')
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
    const settled: Session = { ...session, syncResolution: undefined, syncError: undefined, syncConflict: undefined }
    if (outcome.type === 'pulled') {
      // The server's copy is adopted only over a document that stayed still;
      // otherwise the pending edit is pushed against the old version and the
      // server answers with a conflict the user can see.
      if (stale) return { ...store, session: { ...settled, syncStatus: 'pending' } }
      return {
        data: outcome.document,
        session: { ...settled, saveStatus: 'idle', syncStatus: 'synced', serverVersion: outcome.version, syncedAt: now(), syncDirty: false },
      }
    }
    if (outcome.type === 'pushed') {
      return {
        ...store,
        session: {
          ...settled,
          syncStatus: stale ? 'pending' : 'synced',
          serverVersion: outcome.version,
          syncedAt: now(),
          // Whatever was edited after the push started is still unacknowledged.
          syncDirty: stale,
        },
      }
    }
    if (outcome.type === 'up-to-date') {
      return { ...store, session: { ...settled, syncStatus: 'synced', serverVersion: outcome.version, syncedAt: now() } }
    }
    if (outcome.type === 'conflict') {
      return { ...store, session: { ...session, syncStatus: 'conflict', syncConflict: { version: outcome.version, document: outcome.document } } }
    }
    if (outcome.type === 'revoked') return { ...store, session: { ...settled, syncStatus: 'revoked' } }
    if (outcome.type === 'network') return { ...store, session: { ...settled, syncStatus: outcome.online ? 'failed' : 'offline' } }
    return { ...store, session: { ...settled, syncStatus: 'failed', syncError: outcome.message } }
  }
  if (action.type === 'auditRecord') {
    return commit(store, data, action)
  }
  return store
}

/** The store context: document, session, dispatch, hydration gate. */
interface ClinicContextValue extends Store {
  hydrated: boolean
  dispatch: (action: Action) => void
}

const ClinicContext = createContext<ClinicContextValue>({
  data: initialDocument(),
  session: initialSession,
  hydrated: false,
  dispatch: () => {},
})

/** Debounce window for persisting after the last change (ms). */
const SAVE_DEBOUNCE_MS = 400

/** How often an idle, visible device asks whether another device changed the document. */
const SYNC_POLL_MS = 60_000

export const ClinicProvider = ({ children }: { children: ReactNode }) => {
  const [store, dispatch] = useReducer(reducer, { data: initialDocument(), session: initialSession })
  const { session } = store
  const [hydrated, setHydrated] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  // The latest store for callbacks and the page-hide flush (kept out of effect
  // deps; synced after every render rather than during it).
  const latest = useRef<Store>(store)
  useEffect(() => {
    latest.current = store
  })
  // Device-local sync bookkeeping: this computer's id, the server version it
  // last matched and the change still awaiting the server. It describes the
  // computer, never the clinic, so it stays out of the document.
  const syncMeta = useRef<SyncMeta | null>(null)
  // At most one sync cycle runs at a time; a trigger that lands mid-cycle
  // re-runs when the cycle settles.
  const syncRunning = useRef(false)

  // Restore the persisted document before the first paint of clinic data —
  // the boot screen holds until this resolves (ADR 0012).
  useEffect(() => {
    let alive = true
    void loadState().then((state) => {
      if (!alive) return
      const meta = loadSyncMeta()
      syncMeta.current = meta
      // A change that never reached the server before the app closed is still pending.
      dispatch({ type: 'hydrate', data: state ?? initialDocument(), syncConfig: loadSyncConfig(), unsynced: meta.dirty, deviceId: meta.deviceId })
      setHydrated(true)
    })
    return () => {
      alive = false
    }
  }, [])

  // The sync connection outlives the app session; it is saved whenever it changes.
  useEffect(() => {
    if (!hydrated) return
    saveSyncConfig(store.session.syncConfig ?? null)
  }, [store.session.syncConfig, hydrated])

  // Persist every committed document change (debounced). The session is
  // intentionally not a dependency: save-state updates never re-trigger.
  useEffect(() => {
    if (!hydrated) return
    if (timer.current) clearTimeout(timer.current)
    // An edit counts as unsynced from the moment it happens, not from when a
    // push succeeds: a crash before the next sync still finds it on restart.
    if (latest.current.session.syncDirty && syncMeta.current && !syncMeta.current.dirty) {
      syncMeta.current = { ...syncMeta.current, dirty: true }
      saveSyncMeta(syncMeta.current)
    }
    dispatch({ type: 'session', patch: { saveStatus: 'saving' } })
    timer.current = setTimeout(() => {
      timer.current = null
      // The effect re-runs on every data change, so this is always the latest document.
      saveState(store.data, (error) => {
        if (error) {
          dispatch({ type: 'session', patch: { saveStatus: 'failed', saveError: error } })
          return
        }
        dispatch({ type: 'session', patch: { saveStatus: 'saved', savedAt: now(), saveError: undefined } })
        // Local first: only once the record is safely on disk is it offered to
        // the server. Sync being off, or nothing being unacknowledged, is a no-op.
        if (latest.current.session.syncConfig && (latest.current.session.syncDirty || syncMeta.current?.dirty)) dispatch({ type: 'syncRequest' })
      })
    }, SAVE_DEBOUNCE_MS)
    return () => {
      if (timer.current) clearTimeout(timer.current)
    }
  }, [store.data, hydrated])

  // One sync cycle per trigger. Pushes when this device has an
  // unacknowledged change, otherwise pulls. The outcome is applied by the
  // reducer; this effect only runs the step and persists the bookkeeping. The
  // status is the trigger: every settled cycle changes it, so "pending" always
  // re-runs, and a request that lands mid-cycle settles with the running one.
  useEffect(() => {
    if (!hydrated || !session.syncConfig || session.syncStatus !== 'pending' || syncRunning.current) return
    const config = session.syncConfig
    const meta = syncMeta.current
    if (!meta) return
    const sent = latest.current.data
    const dirty = latest.current.session.syncDirty || meta.dirty
    syncRunning.current = true
    dispatch({ type: 'session', patch: { syncStatus: 'syncing' } })
    void runSync({ config, meta, document: sent, dirty, online: navigator.onLine, resolution: session.syncResolution }).then((result) => {
      syncRunning.current = false
      // The server's newer copy is never adopted over an edit made while it
      // was being fetched: the bookkeeping stays as it was, so the pending
      // push meets that copy as a visible conflict instead of overwriting it.
      const editedSince = latest.current.data !== sent
      if (result.outcome.type === 'pulled' && editedSince) {
        dispatch({ type: 'syncSettled', outcome: result.outcome, sent })
        return
      }
      // An edit made during the cycle stays unsynced whatever the cycle achieved.
      const stillDirty = result.meta.dirty || (editedSince && latest.current.session.syncDirty)
      syncMeta.current = stillDirty ? { ...result.meta, dirty: true } : result.meta
      saveSyncMeta(syncMeta.current)
      dispatch({ type: 'syncSettled', outcome: result.outcome, sent })
    })
  }, [hydrated, session.syncConfig, session.syncStatus, session.syncResolution])

  // Other devices change the document while this one sits open: catch up when
  // the network returns, when the page becomes visible, and periodically.
  useEffect(() => {
    const refresh = () => dispatch({ type: 'syncRequest' })
    const onVisibility = () => {
      if (document.visibilityState === 'visible') refresh()
    }
    const interval = window.setInterval(onVisibility, SYNC_POLL_MS)
    window.addEventListener('online', refresh)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.clearInterval(interval)
      window.removeEventListener('online', refresh)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  // Drafts must be recoverable when the app closes (design-plan §4): a page
  // hide (tab close, window close, navigation) flushes the pending write
  // instead of waiting out the debounce window.
  useEffect(() => {
    const flush = () => {
      if (latest.current.session.saveStatus === 'saving') {
        saveState(latest.current.data, () => {})
      }
    }
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush()
    }
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  const value = useMemo(() => ({ ...store, hydrated, dispatch }), [store, hydrated])
  return <ClinicContext.Provider value={value}>{children}</ClinicContext.Provider>
}

export const useClinic = () => useContext(ClinicContext)

/**
 * The devices registered against the same clinic document, for the sync
 * panel. `devices` is null until the list arrives — and stays null when the
 * server cannot be reached, so the panel never shows a stale list as current.
 */
export const useSyncDevices = () => {
  const { data, session, dispatch } = useClinic()
  const [devices, setDevices] = useState<SyncDevice[] | null>(null)
  const [notice, setNotice] = useState<'revoked' | 'failed' | 'registered' | 'register-failed' | null>(null)
  const [registrationError, setRegistrationError] = useState<string | null>(null)
  const config = session.syncConfig
  const clinicId = data.clinic.id

  useEffect(() => {
    if (!config) return
    let alive = true
    void listDevices(config, clinicId).then((rows) => {
      if (alive) setDevices(rows)
    })
    return () => {
      alive = false
    }
  }, [config, clinicId])

  const revoke = async (deviceId: string) => {
    if (!config) return
    // Revoking blocks a device from the server; its own records stay on it.
    const revoked = await revokeDevice(config, clinicId, deviceId)
    setNotice(revoked ? 'revoked' : 'failed')
    if (revoked) setDevices(await listDevices(config, clinicId))
  }

  /**
   * Trades the administrator token in the connection for this device's own
   * token. The device id is the one stored on this computer, so the token can
   * only ever act as this device.
   */
  const register = async () => {
    if (!config || !session.syncDeviceId) return
    const result = await registerDevice(config, clinicId, session.syncDeviceId, config.deviceName)
    if (!result.ok) {
      setNotice('register-failed')
      setRegistrationError(result.message ?? null)
      return
    }
    setNotice('registered')
    setRegistrationError(null)
    // Saving the connection refreshes the device list and syncs with the new token.
    dispatch({ type: 'syncConfigure', url: config.url, deviceName: config.deviceName, token: result.registration.token, clinicId })
  }

  return { devices, notice, revoke, register, registrationError }
}

/** What a confirmed restore reports back to the clinic. */
interface RestoreReport {
  manifest: BackupManifest
  /** Where the data that was replaced now lives, when there was any. */
  rollbackPath?: string
}

/** A backup the clinic is about to restore: what it holds, and the action
 * that applies it once they confirm. */
export interface RestorePreview {
  manifest: BackupManifest
  confirm: () => Promise<RestoreReport>
}

export interface DataTools {
  /** Writes a backup; resolves to where it went, or null when cancelled. */
  backup: () => Promise<string | null>
  /** Asks for a backup file and reads its manifest; null when cancelled. */
  previewRestore: () => Promise<RestorePreview | null>
  /** The same preview for one of the local daily snapshots. */
  previewSnapshot: (snapshot: SnapshotSummary) => Promise<RestorePreview>
  snapshots: () => Promise<SnapshotSummary[]>
  /** Local database health and attachment files that have disappeared. */
  status: () => Promise<{ database: DatabaseStatus | null; missingFiles: string[] }>
}

/**
 * Data safety for Settings (docs/BACKEND.md B1): backup, restore and local
 * snapshot access. The UI never touches the backup transport; the restore is
 * dispatched as one reducer action, so the document and its audit event
 * change together.
 */
export const useDataTools = (): DataTools => {
  const { data, dispatch } = useClinic()
  return useMemo(() => {
    const apply = (outcome: RestoreOutcome): RestoreReport => {
      dispatch({ type: 'restore', data: outcome.state })
      return { manifest: outcome.manifest, rollbackPath: outcome.rollbackPath }
    }
    return {
      backup: () => createBackup(data),
      previewRestore: async () => {
        const source = await pickBackup()
        if (!source) return null
        const manifest = await readBackupManifest(source)
        return { manifest, confirm: async () => apply(await restoreBackup(source)) }
      },
      previewSnapshot: async (snapshot) => {
        const manifest = await inspectSnapshot(snapshot)
        return { manifest, confirm: async () => apply(await restoreSnapshot(snapshot)) }
      },
      snapshots: listSnapshots,
      status: async () => ({ database: await databaseStatus(), missingFiles: await missingAttachmentFiles() }),
    }
  }, [data, dispatch])
}

/** A parsed file waiting for the clinic to confirm the import. */
export interface ImportPreview {
  kind: 'csv' | 'document'
  fileName: string
  sourceHash: string
  /** When the same file was imported before (from the audit trail). */
  alreadyImportedAt?: string
  /** CSV: the rows the reducer will import. */
  rows?: ImportRow[]
  /** CSV: rows that cannot be imported, with a reason code. */
  skipped?: ImportSkipped[]
  /** CSV: headers no column matched. */
  unmatchedHeaders?: string[]
  /** VetCare file: the raw document, validated again by the reducer. */
  document?: unknown
  /** VetCare file: record counts per collection, for the preview. */
  counts?: Record<string, number>
}

export interface ImportTools {
  /** Reads and parses a file without changing anything. Throws an Error
   * whose message is a stable code (`import.invalid_json`, …). */
  preview: (file: File) => Promise<ImportPreview>
  /** Applies a reviewed preview as one audited reducer transition. */
  apply: (preview: ImportPreview) => void
}

export const useImportTools = (): ImportTools => {
  const { data, dispatch } = useClinic()
  return useMemo(
    () => ({
      preview: async (file) => {
        const bytes = new Uint8Array(await file.arrayBuffer())
        const sourceHash = await sha256Hex(bytes)
        const alreadyImportedAt = data.audit.find((event) => event.action === 'clinic.import' && event.summary.includes(sourceHash.slice(0, 8)))?.occurredAt
        const text = decodeText(bytes)
        if (text.trimStart().startsWith('{')) {
          let raw: unknown
          try {
            raw = JSON.parse(text)
          } catch {
            throw new Error('import.invalid_json')
          }
          const wrapped = raw as { format?: string; state?: unknown }
          const document = wrapped.format === 'vetcare-export' ? wrapped.state : raw
          const state = parseClinicState(document)
          if (!state) throw new Error('import.invalid_document')
          const counts = Object.fromEntries(CLINIC_STATE_COLLECTIONS.map((key) => [key, state[key].length]))
          return { kind: 'document' as const, fileName: file.name, sourceHash, alreadyImportedAt, document, counts }
        }
        const spreadsheet = parseSpreadsheet(text)
        return { kind: 'csv' as const, fileName: file.name, sourceHash, alreadyImportedAt, rows: spreadsheet.rows, skipped: spreadsheet.skipped, unmatchedHeaders: spreadsheet.unmatched }
      },
      apply: (preview) => {
        if (preview.kind === 'csv' && preview.rows) {
          dispatch({ type: 'importRows', rows: preview.rows, source: preview.fileName, sourceHash: preview.sourceHash })
        } else if (preview.kind === 'document') {
          dispatch({ type: 'importDocument', document: preview.document, source: preview.fileName, sourceHash: preview.sourceHash })
        }
      },
    }),
    [data.audit, dispatch],
  )
}
