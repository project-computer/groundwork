import type { Mutation } from '@vetcare/sync-engine'
import type { Attachment, ClinicState, Owner, Patient, Prescription, Treatment, Visit } from '../domain/types'

/**
 * Diffs one reducer transition into row-level outbox mutations (ADR-0049).
 * The reducer stays the only writer of the local document; this pure function
 * turns the changed entities into idempotent mutations the outbox can drain.
 * Unchanged entities keep their object identity, so the diff is proportional
 * to what actually changed rather than the whole document.
 */

export interface MutationOptions {
  /** Monotonic client timestamp seed; one is used per generated mutation. */
  now?: number
  /** Mutation id factory (tests inject a deterministic one). */
  newId?: () => string
  /** Filters legacy non-UUID ids that the server cannot accept. */
  acceptId?: (id: string) => boolean
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const isUuid = (value: string): boolean => UUID_PATTERN.test(value)

const vitals = (visit: Visit) => ({
  weightKg: visit.pe.weightKg,
  tempC: visit.pe.tempC,
  heartRate: visit.pe.heartRate,
  respRate: visit.pe.respRate,
})

const vitalsChanged = (a: Visit, b: Visit): boolean =>
  a.pe.weightKg !== b.pe.weightKg ||
  a.pe.tempC !== b.pe.tempC ||
  a.pe.heartRate !== b.pe.heartRate ||
  a.pe.respRate !== b.pe.respRate

const sameDiagnoses = (a: Visit, b: Visit): boolean => JSON.stringify(a.assessment.diagnoses) === JSON.stringify(b.assessment.diagnoses)

const dateOnly = (value: string | undefined): string | null => (value && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : null)

const weightOrNull = (value: string | undefined): string | null => (value && value.trim() ? value.trim() : null)

const ownerPayload = (owner: Owner): Record<string, unknown> => ({
  name: owner.name,
  phone: owner.phone,
  email: owner.email?.trim() || null,
  address: owner.address?.trim() || null,
})

const patientPayload = (patient: Patient): Record<string, unknown> => ({
  owner_id: patient.ownerId,
  mrn: patient.mrn,
  name: patient.name,
  species: patient.species,
  breed: patient.breed ?? '',
  sex: patient.sex ?? '',
  birth_date: dateOnly(patient.birthDate),
  weight_kg: weightOrNull(patient.weightKg),
  microchip: patient.microchip?.trim() || null,
  allergies: patient.allergies ?? [],
  medical_alerts: patient.medicalAlerts ?? [],
  diagnoses: patient.diagnoses ?? [],
})

const treatmentPayload = (visitId: string, item: Treatment, deleted = false): Record<string, unknown> => ({
  visit_id: visitId,
  name: item.description,
  notes: '',
  deleted,
})

const prescriptionPayload = (visitId: string, row: Prescription, deleted = false): Record<string, unknown> => ({
  visit_id: visitId,
  medication: row.medication ?? '',
  dose: row.dose ?? '',
  route: row.route ?? '',
  frequency: row.frequency ?? '',
  duration: row.duration ?? '',
  quantity: row.quantity ?? '',
  instructions: row.instructions ?? '',
  deleted,
})

const hasPrescriptionContent = (row: Prescription): boolean =>
  [row.medication, row.dose, row.route, row.frequency, row.duration, row.quantity, row.instructions].some((value) => (value ?? '').trim() !== '')

const sectionPayload = (section: string, fields: Record<string, unknown>): Record<string, unknown> | null => {
  const present = Object.entries(fields).filter(([, value]) => value !== undefined)
  if (present.length === 0) return null
  return { section, ...Object.fromEntries(present) }
}

export const visitContentMutations = (visit: Visit): Array<Record<string, unknown>> => {
  const payloads: Array<Record<string, unknown>> = []
  const add = (section: string, fields: Record<string, unknown>) => {
    const payload = sectionPayload(section, fields)
    if (payload) payloads.push(payload)
  }
  if (visit.cc !== '') add('cc', { cc: visit.cc })
  if (visit.hx !== '') add('hx', { hx: visit.hx })
  if (visit.pe.weightKg || visit.pe.tempC || visit.pe.heartRate || visit.pe.respRate || visit.pe.notes) {
    add('pe', { pe_vitals: vitals(visit), pe_notes: visit.pe.notes })
  }
  if (visit.assessment.notes || visit.assessment.diagnoses.length > 0) {
    add('assessment', { assessment: visit.assessment.notes, diagnoses: visit.assessment.diagnoses })
  }
  if (visit.plan.text || visit.plan.followUpDate) {
    add('plan', { plan: visit.plan.text, ...(visit.plan.followUpDate ? { follow_up_date: visit.plan.followUpDate } : {}) })
  }
  return payloads
}

interface StageContext {
  push: (entityType: Mutation['entity_type'], entityId: string, payload: Record<string, unknown>) => void
  accept: (id: string) => boolean
}

const stageVisitContent = (visit: Visit, ctx: StageContext): void => {
  if (!ctx.accept(visit.id)) return
  for (const payload of visitContentMutations(visit)) {
    ctx.push('visit_section', visit.id, payload)
  }
  for (const item of visit.tx.items) {
    if (!ctx.accept(item.id) || item.description.trim() === '') continue
    ctx.push('visit_treatment', item.id, treatmentPayload(visit.id, item))
  }
  for (const row of visit.rx.items) {
    if (!ctx.accept(row.id) || !hasPrescriptionContent(row)) continue
    ctx.push('visit_prescription', row.id, prescriptionPayload(visit.id, row))
  }
}

const stageVisitDiff = (previous: Visit, next: Visit, ctx: StageContext): void => {
  if (!ctx.accept(next.id)) return
  // Finalized visits are locked; finalization and amendments travel through
  // the explicit REST lifecycle calls, never through field mutations.
  if (next.status === 'finalized') return

  const add = (section: string, fields: Record<string, unknown>) => {
    const payload = sectionPayload(section, fields)
    if (payload) ctx.push('visit_section', next.id, payload)
  }
  if (previous.cc !== next.cc) add('cc', { cc: next.cc })
  if (previous.hx !== next.hx) add('hx', { hx: next.hx })

  if (vitalsChanged(previous, next) || previous.pe.notes !== next.pe.notes) {
    add('pe', {
      ...(vitalsChanged(previous, next) ? { pe_vitals: vitals(next) } : {}),
      ...(previous.pe.notes !== next.pe.notes ? { pe_notes: next.pe.notes } : {}),
    })
  }

  if (previous.assessment.notes !== next.assessment.notes || !sameDiagnoses(previous, next)) {
    add('assessment', {
      ...(previous.assessment.notes !== next.assessment.notes ? { assessment: next.assessment.notes } : {}),
      ...(!sameDiagnoses(previous, next) ? { diagnoses: next.assessment.diagnoses } : {}),
    })
  }

  if (previous.plan.text !== next.plan.text || previous.plan.followUpDate !== next.plan.followUpDate) {
    add('plan', {
      ...(previous.plan.text !== next.plan.text ? { plan: next.plan.text } : {}),
      ...(previous.plan.followUpDate !== next.plan.followUpDate
        ? next.plan.followUpDate
          ? { follow_up_date: next.plan.followUpDate }
          : { clear_follow_up_date: true }
        : {}),
    })
  }

  const previousTreatments = new Map(previous.tx.items.map((item) => [item.id, item]))
  for (const item of next.tx.items) {
    const before = previousTreatments.get(item.id)
    previousTreatments.delete(item.id)
    if (!ctx.accept(item.id)) continue
    if (before === undefined) {
      if (item.description.trim() !== '') ctx.push('visit_treatment', item.id, treatmentPayload(next.id, item))
    } else if (before !== item && (before.description !== item.description || item.description.trim() !== '')) {
      ctx.push('visit_treatment', item.id, treatmentPayload(next.id, item))
    }
  }
  for (const [id, item] of previousTreatments) {
    if (ctx.accept(id)) ctx.push('visit_treatment', id, treatmentPayload(next.id, item, true))
  }

  const previousPrescriptions = new Map(previous.rx.items.map((row) => [row.id, row]))
  for (const row of next.rx.items) {
    const before = previousPrescriptions.get(row.id)
    previousPrescriptions.delete(row.id)
    if (!ctx.accept(row.id)) continue
    if (before === undefined) {
      if (hasPrescriptionContent(row)) ctx.push('visit_prescription', row.id, prescriptionPayload(next.id, row))
    } else if (before !== row && (JSON.stringify(before) !== JSON.stringify(row) || hasPrescriptionContent(row))) {
      ctx.push('visit_prescription', row.id, prescriptionPayload(next.id, row))
    }
  }
  for (const [id, row] of previousPrescriptions) {
    if (ctx.accept(id)) ctx.push('visit_prescription', id, prescriptionPayload(next.id, row, true))
  }
}

/** Every syncable entity in a document as upsert mutations (initial connect, restore). */
export const snapshotMutations = (data: ClinicState, options: MutationOptions = {}): Mutation[] => {
  const mutations: Mutation[] = []
  const ctx = createContext(mutations, options)
  for (const owner of data.owners) {
    if (ctx.accept(owner.id)) ctx.push('owner', owner.id, ownerPayload(owner))
  }
  for (const patient of data.patients) {
    if (ctx.accept(patient.id) && ctx.accept(patient.ownerId)) ctx.push('patient', patient.id, patientPayload(patient))
  }
  for (const visit of data.visits) {
    if (!ctx.accept(visit.id)) continue
    ctx.push('visit', visit.id, { patient_id: visit.patientId, opened_at: visit.openedAt })
    stageVisitContent(visit, ctx)
  }
  return mutations
}

const createContext = (mutations: Mutation[], options: MutationOptions): StageContext => {
  const accept = options.acceptId ?? isUuid
  const newId = options.newId ?? (() => crypto.randomUUID())
  let timestamp = options.now ?? Date.now()
  return {
    accept,
    push: (entityType, entityId, payload) => {
      mutations.push({
        mutation_id: newId(),
        entity_type: entityType,
        entity_id: entityId,
        payload,
        client_timestamp: timestamp++,
      })
    },
  }
}

/** Mutations for entities that changed between two documents of the same clinic. */
export const clinicMutations = (previous: ClinicState, next: ClinicState, options: MutationOptions = {}): Mutation[] => {
  const mutations: Mutation[] = []
  const ctx = createContext(mutations, options)

  const previousOwners = new Map(previous.owners.map((owner) => [owner.id, owner]))
  for (const owner of next.owners) {
    if (previousOwners.get(owner.id) === owner) continue
    if (ctx.accept(owner.id)) ctx.push('owner', owner.id, ownerPayload(owner))
  }

  const previousPatients = new Map(previous.patients.map((patient) => [patient.id, patient]))
  for (const patient of next.patients) {
    if (previousPatients.get(patient.id) === patient) continue
    if (ctx.accept(patient.id) && ctx.accept(patient.ownerId)) ctx.push('patient', patient.id, patientPayload(patient))
  }

  const previousVisits = new Map(previous.visits.map((visit) => [visit.id, visit]))
  for (const visit of next.visits) {
    const before = previousVisits.get(visit.id)
    if (before === undefined) {
      if (!ctx.accept(visit.id)) continue
      ctx.push('visit', visit.id, { patient_id: visit.patientId, opened_at: visit.openedAt })
      stageVisitContent(visit, ctx)
    } else if (before !== visit) {
      stageVisitDiff(before, visit, ctx)
    }
  }

  return mutations
}

/** Attachment metadata travels through media presign/confirm, not the outbox diff. */
export const isLocalOnlyEntity = (entity: Owner | Patient | Visit | Attachment): boolean =>
  (entity as Attachment).storage !== undefined
