interface Clinic {
  id: string
  name: string
  address?: string
  phone?: string
  email?: string
  timezone: string
  currency: string
  setupComplete?: boolean
}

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

interface Vitals {
  weightKg: string
  tempC: string
  heartRate: string
  respRate: string
}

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

interface Treatment {
  id: string
  description: string
}

export interface Diagnosis {
  id: string
  description: string
  status: 'provisional' | 'confirmed'
}

export interface Visit {
  id: string
  patientId: string
  appointmentId?: string
  openedAt: string
  cc: string
  hx: string
  pe: Vitals & { notes: string }
  assessment: { notes: string; diagnoses: Diagnosis[] }
  tx: { items: Treatment[] }
  rx: { items: Prescription[] }
  plan: { text: string; followUpDate?: string }
  version: number
}

export interface Attachment {
  id: string
  patientId: string
  visitId?: string
  kind: 'photo' | 'document'
  caption: string
  mime: string
  bytes: number
  storage: 'local-file' | 'local-idb' | 'cloud'
  storageKey?: string
  contentHash?: string
  createdAt: string
}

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

export const CLINIC_STATE_COLLECTIONS = [
  'owners',
  'patients',
  'appointments',
  'visits',
  'attachments',
  'audit',
] as const

export const createEmptyClinicState = (newId: () => string = () => crypto.randomUUID()): ClinicState => ({
  clinic: {
    id: newId(),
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
