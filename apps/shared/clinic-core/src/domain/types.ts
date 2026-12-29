/**
 * The clinic document (ADR 0012): one JSON document in the local store —
 * SQLite on the desktop, localStorage in the browser. Scope is the P0
 * validation build: Patients, Visits (the clinical encounter) and Settings.
 * Cloud sync, inventory, billing, scheduling and RBAC return after the core
 * workflow is validated (see docs/design-plan).
 */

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
}

/** The person responsible for one or more Patients (see CONTEXT.md). */
export interface Owner {
  id: string
  name: string
  phone: string
  email?: string
  address?: string
  version: number
  updatedAt?: string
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
  /** Structured patient-level diagnoses (aligned with the API Patient entity). */
  diagnoses?: Diagnosis[]
  version: number
  updatedAt?: string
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
export interface Prescription {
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
export interface Treatment {
  id: string
  description: string
}

export interface Diagnosis {
  id: string
  description: string
  status: 'provisional' | 'confirmed'
}

export type VisitStatus = 'draft' | 'finalized'

/**
 * An append-only correction recorded after a Visit is finalized
 * (ADR-0046/0049). Amendments are never edited or deleted.
 */
export interface VisitAmendment {
  id: string
  visitId: string
  authorId: string
  reason: string
  content: string
  createdAt: string
}

/**
 * A single clinical encounter (see CONTEXT.md). One page, seven labelled
 * sections — CC, Hx, PE, Assessment, TX, RX, Plan. A Draft saves continuously
 * and is freely editable; finalizing locks the Visit, after which corrections
 * are append-only Amendments. A review dialog offers a readable summary.
 */
export interface Visit {
  id: string
  patientId: string
  /** Set when the visit was opened from an appointment (local-only link). */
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
  /** Draft visits are editable; finalized visits are locked. */
  status: VisitStatus
  finalizedAt?: string
  amendments: VisitAmendment[]
  version: number
  updatedAt?: string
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
  /** Upload lifecycle for cloud sync: pending, uploaded, failed. */
  uploadStatus?: 'pending' | 'uploaded' | 'failed'
  createdAt: string
  updatedAt?: string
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
  audit: AuditEvent[]
}

/**
 * The collection keys every clinic document must carry. The fixture
 * (`apps/core/fixtures/clinic-document.json`) is the single source: the Rust guards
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
  status: 'draft',
  amendments: [],
  version: 1,
})

/** Backfills sections and lifecycle fields a document saved by an older build
 * may be missing (status, finalizedAt, amendments, patient diagnoses). */
export const normalizeVisit = (visit: Visit): Visit => {
  const raw = visit as Visit & Record<string, unknown>
  const blank = newVisit(raw.id, raw.patientId, raw.openedAt)
  return {
    ...blank,
    ...raw,
    status: raw.status === 'finalized' ? 'finalized' : 'draft',
    finalizedAt: typeof raw.finalizedAt === 'string' ? raw.finalizedAt : undefined,
    amendments: Array.isArray(raw.amendments) ? (raw.amendments as VisitAmendment[]) : [],
    pe: { ...blank.pe, ...visit.pe },
    assessment: { ...blank.assessment, ...visit.assessment },
    tx: { items: visit.tx?.items ?? [] },
    rx: { items: visit.rx?.items ?? [] },
    plan: { ...blank.plan, ...visit.plan },
  }
}
