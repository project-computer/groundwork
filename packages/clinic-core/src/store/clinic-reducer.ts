import { formatMrn } from '../lib/format'
import { defaultReducerPorts, type ReducerPorts } from '../ports'
import { clinicNowIso } from '../lib/schedule'
import { parseClinicState } from '../domain/guards'
import type { Appointment, AppointmentStatus, Attachment, AuditEvent, ClinicState, Owner, Patient, Visit } from '../domain/types'
import { CLINIC_STATE_COLLECTIONS, newVisit } from '../domain/types'
import { normalizeDate, normalizeSex, normalizeSpecies, type ImportReport, type ImportRow } from '../domain/import'
import type { SyncConfig } from '../sync/types'
import type { SyncOutcome, SyncResolution, SyncStatus } from '../sync/engine'

/** Pure transitions only (ADR-0039) — no React, persistence or sync; the provider owns those. */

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


/** `2026-12-07T10:30:00…` → `2026-12-07 10:30`, for audit summaries. */
const stamp = (iso: string) => iso.slice(0, 16).replace('T', ' ')

/** Applies a patch to one appointment and bumps its version. */
const patchAppointment = (data: ClinicState, id: string, patch: Partial<Appointment>): ClinicState => ({
  ...data,
  appointments: data.appointments.map((appointment) =>
    appointment.id === id ? { ...appointment, ...patch, version: appointment.version + 1 } : appointment,
  ),
})

export type Action =
  | { type: 'session'; patch: Partial<Session> }
  | { type: 'hydrate'; data: ClinicState; syncConfig?: SyncConfig | null; unsynced?: boolean; deviceId?: string }
  | { type: 'restore'; data: ClinicState }
  | { type: 'clinicUpdate'; patch: Partial<Omit<ClinicState['clinic'], 'id'>> }
  | { type: 'ownerCreate'; owner: Omit<Owner, 'version'> }
  | { type: 'ownerUpdate'; id: string; patch: Partial<Omit<Owner, 'id'>> }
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
  | { type: 'syncConfigure'; url: string; deviceName: string; token?: string; clinicId?: string }
  | { type: 'syncDisable' }
  | { type: 'syncRequest' }
  | { type: 'syncResolve'; choice: SyncResolution['choice'] }
  | { type: 'syncSettled'; outcome: SyncOutcome<ClinicState>; sent: ClinicState }
  | { type: 'importRows'; rows: ImportRow[]; source?: string; sourceHash?: string }
  | { type: 'importDocument'; document: unknown; source?: string; sourceHash?: string }
  | { type: 'auditRecord'; action: string; entityType: string; entityId: string; summary: string }

/**
 * Records a refused action in state (ADR-0015) — the UI can always explain a
 * no-op. Cleared by the next successful commit; never audited.
 */
const reject = (store: Store, code: string, message: string, ports: ReducerPorts = defaultReducerPorts): Store => ({
  ...store,
  session: { ...store.session, lastRejection: { code, message, at: ports.clock.now().toISOString() } },
})

/**
 * Every business mutation passes through here so the record change and its
 * audit event land in the same state transition — the in-memory equivalent
 * of a single SQLite transaction. A successful commit clears any pending
 * rejection.
 */
const commit = (store: Store, data: ClinicState, entry: { action: string; entityType: string; entityId: string; summary: string }, ports: ReducerPorts = defaultReducerPorts): Store => {
  const event: AuditEvent = { id: ports.id.newId(), occurredAt: ports.clock.now().toISOString(), ...entry }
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

/** Microchip identity for uniqueness: blank chips never collide. */
const chipKey = (microchip?: string): string => microchip?.trim().toLowerCase() ?? ''

const mapVisit = (data: ClinicState, id: string, fn: (visit: Visit) => Visit): ClinicState => ({
  ...data,
  visits: data.visits.map((visit) => (visit.id === id ? { ...fn(visit), version: visit.version + 1 } : visit)),
})

/** Only writer of the clinic document; invariants live here (AGENT.md rule 5), explained via `lastRejection`. */
export const reducer = (store: Store, action: Action, ports: ReducerPorts = defaultReducerPorts): Store => {
  const { data, session } = store
  const commitHere = (nextData: ClinicState, entry: { action: string; entityType: string; entityId: string; summary: string }): Store => commit(store, nextData, entry, ports)
  const rejectHere = (code: string, message: string): Store => reject(store, code, message, ports)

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
    // A restored document replaces everything on this device
    // (docs/data-model.md, Backup format): the backup was verified before
    // dispatch, and the restore itself
    // is recorded in the restored document's audit trail. Open views reset
    // because their ids may no longer exist.
    const event: AuditEvent = {
      id: ports.id.newId(),
      occurredAt: ports.clock.now().toISOString(),
      action: 'data.restore',
      entityType: 'clinic',
      entityId: action.data.clinic.id,
      summary: `Restored the clinic records (${action.data.patients.length} patients, ${action.data.visits.length} visits).`,
    }
    return {
      data: { ...action.data, audit: [event, ...action.data.audit] },
      // A restore replaces the document wholesale, so whatever the server acknowledged for the old lineage no longer describes this copy: it must be pushed (BUG-01), never reported up-to-date.
      session: { ...session, view: 'patients', patientId: undefined, visitId: undefined, profileTab: undefined, saveStatus: 'idle', lastRejection: undefined, syncDirty: true },
    }
  }
  if (action.type === 'importRows') {
    // One audited transition for the whole file (docs/architecture.md): the
    // reducer owns owner matching, patient dedupe and MRN sequencing, so a
    // crash can never leave half a clinic imported.
    const owners = [...data.owners]
    const patients = [...data.patients]
    const visits = [...data.visits]
    let sequence = maxMrnSequence(patients)
    const report: ImportReport = { ownersAdded: 0, patientsAdded: 0, patientsSkipped: 0, visitsAdded: 0, visitsSkipped: 0, recordsKept: 0, skipped: [] }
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
        const created: Owner = { id: ports.id.newId(), name: ownerName, phone, email: row.ownerEmail, address: row.ownerAddress, version: 1 }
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
          id: ports.id.newId(),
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
        } else if (visits.some((visit) => visit.patientId === patientId && visit.openedAt.slice(0, 10) === openedAt.slice(0, 10) && visit.cc.trim() === note)) {
          // Re-importing the same file adds nothing (BUG-06): an identical
          // visit (same patient, day and note) already exists.
          report.visitsSkipped += 1
        } else {
          const visit = newVisit(ports.id.newId(), patientId, openedAt)
          visit.cc = note
          visits.push(visit)
          report.visitsAdded += 1
        }
      }
    }
    const committed = commitHere({ ...data, owners, patients, visits }, {
      action: 'clinic.import',
      entityType: 'clinic',
      entityId: data.clinic.id,
      summary: `Imported ${report.patientsAdded} patients and ${report.visitsAdded} visits from ${action.source ?? 'a spreadsheet'}${action.sourceHash ? ` (${action.sourceHash.slice(0, 8)})` : ''}.`,
    })
    return { ...committed, session: { ...committed.session, lastImport: report } }
  }
  if (action.type === 'importDocument') {
    const incoming = parseClinicState(action.document)
    if (!incoming) return rejectHere('import.invalid_document', 'That file is not a VetCare clinic document.')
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
      visitsSkipped: 0,
      recordsKept: kept,
      skipped: [],
    }
    const committed = commitHere(merged, {
      action: 'clinic.import',
      entityType: 'clinic',
      entityId: data.clinic.id,
      summary: `Merged ${report.patientsAdded} patients and ${report.visitsAdded} visits from ${action.source ?? 'a file'}${action.sourceHash ? ` (${action.sourceHash.slice(0, 8)})` : ''}; ${kept} records already existed and were kept.`,
    })
    return { ...committed, session: { ...committed.session, lastImport: report } }
  }
  if (action.type === 'clinicUpdate') {
    return commitHere({ ...data, clinic: { ...data.clinic, ...action.patch } }, {
      action: 'clinic.update',
      entityType: 'clinic',
      entityId: data.clinic.id,
      summary: 'Updated the clinic profile.',
    })  }
  if (action.type === 'ownerCreate') {
    const owner: Owner = { ...action.owner, version: 1 }
    return commitHere({ ...data, owners: [...data.owners, owner] }, {
      action: 'owner.create',
      entityType: 'owner',
      entityId: owner.id,
      summary: `Registered owner ${owner.name}.`,
    })
  }
  if (action.type === 'ownerUpdate') {
    const target = data.owners.find((owner) => owner.id === action.id)
    if (!target) return rejectHere('owner.not_found', 'That owner no longer exists.')
    if (action.patch.name !== undefined && !action.patch.name.trim()) {
      return rejectHere('owner.name_required', 'Give the owner a name.')
    }
    if (action.patch.phone !== undefined && !action.patch.phone.trim()) {
      return rejectHere('owner.phone_required', 'Give the owner a phone number.')
    }
    const owners = data.owners.map((owner) => (owner.id === action.id ? { ...owner, ...action.patch, version: owner.version + 1 } : owner))
    return commitHere({ ...data, owners }, {
      action: 'owner.update',
      entityType: 'owner',
      entityId: action.id,
      summary: `Updated owner ${target.name}.`,
    })
  }
  if (action.type === 'patientCreate') {
    if (!action.patient.name?.trim()) {
      return rejectHere('patient.name_required', 'Give the patient a name.')
    }
    if (action.patient.id && data.patients.some((patient) => patient.id === action.patient.id)) {
      return rejectHere('patient.duplicate_id', 'A patient with that id already exists.')
    }
    if (action.patient.mrn && data.patients.some((patient) => patient.mrn === action.patient.mrn)) {
      return rejectHere('patient.duplicate_mrn', 'A patient with that MRN already exists.')
    }
    const chip = chipKey(action.patient.microchip)
    if (chip && data.patients.some((patient) => chipKey(patient.microchip) === chip)) {
      return rejectHere('patient.duplicate_microchip', 'A patient with that microchip number already exists.')
    }
    if (!data.owners.some((owner) => owner.id === action.ownerId)) {
      return rejectHere('owner.not_found', 'That owner no longer exists — register the owner again.')
    }
    const patient: Patient = {
      ...action.patient,
      id: action.patient.id ?? ports.id.newId(),
      ownerId: action.ownerId,
      mrn: action.patient.mrn ?? nextMrn(data.patients),
      allergies: action.patient.allergies ?? [],
      medicalAlerts: action.patient.medicalAlerts ?? [],
      version: 1,
    }
    return commitHere({ ...data, patients: [...data.patients, patient] }, {
      action: 'patient.create',
      entityType: 'patient',
      entityId: patient.id,
      summary: `Registered patient ${patient.name} (${patient.mrn}).`,
    })
  }
  if (action.type === 'patientUpdate') {
    const target = data.patients.find((patient) => patient.id === action.id)
    if (!target) return rejectHere('patient.not_found', 'That patient no longer exists.')
    if (action.patch.name !== undefined && !action.patch.name.trim()) {
      return rejectHere('patient.name_required', 'Give the patient a name.')
    }
    const chip = chipKey(action.patch.microchip)
    if (
      chip &&
      chip !== chipKey(target.microchip) &&
      data.patients.some((patient) => patient.id !== action.id && chipKey(patient.microchip) === chip)
    ) {
      return rejectHere('patient.duplicate_microchip', 'A patient with that microchip number already exists.')
    }
    const patients = data.patients.map((patient) => (patient.id === action.id ? { ...patient, ...action.patch, version: patient.version + 1 } : patient))
    return commitHere({ ...data, patients }, {
      action: 'patient.update',
      entityType: 'patient',
      entityId: action.id,
      summary: `Updated patient ${target.name}.`,
    })
  }
  if (action.type === 'bookAppointment') {
    if (!data.patients.some((patient) => patient.id === action.appointment.patientId)) {
      return rejectHere('patient.not_found', 'That patient no longer exists — the appointment cannot be booked.')
    }
    const appointment: Appointment = { ...action.appointment, id: ports.id.newId(), status: 'booked', version: 1 }
    return commitHere({ ...data, appointments: [...data.appointments, appointment] }, {
      action: 'appointment.book',
      entityType: 'appointment',
      entityId: appointment.id,
      summary: `Booked ${stamp(action.appointment.startsAt)} — ${action.appointment.reason || 'consultation'}.`,
    })
  }
  if (action.type === 'rescheduleAppointment') {
    const target = data.appointments.find((appointment) => appointment.id === action.id)
    if (!target) return rejectHere('appointment.not_found', 'That appointment no longer exists.')
    if (target.status === 'completed' || target.status === 'cancelled' || target.status === 'no_show') {
      return rejectHere('appointment.not_reschedulable', `A ${target.status.replace('_', ' ')} appointment cannot be rescheduled.`)
    }
    const appointments = patchAppointment(data, action.id, {
      startsAt: action.startsAt,
      durationMin: action.durationMin ?? target.durationMin,
    })
    return commitHere(appointments, {
      action: 'appointment.reschedule',
      entityType: 'appointment',
      entityId: action.id,
      summary: `Rescheduled to ${stamp(action.startsAt)}.`,
    })
  }
  if (action.type === 'setAppointmentStatus') {
    const target = data.appointments.find((appointment) => appointment.id === action.id)
    if (!target) return rejectHere('appointment.not_found', 'That appointment no longer exists.')
    const transitions: Record<AppointmentStatus, AppointmentStatus[]> = {
      booked: ['checked_in', 'cancelled', 'no_show'],
      checked_in: ['in_consult', 'cancelled', 'no_show'],
      in_consult: ['completed', 'cancelled'],
      completed: [],
      cancelled: [],
      no_show: [],
    }
    if (!transitions[target.status].includes(action.status)) {
      return rejectHere('appointment.invalid_transition', `A ${target.status.replace('_', ' ')} appointment cannot become ${action.status.replace('_', ' ')}.`)
    }
    const appointments = patchAppointment(data, action.id, { status: action.status })
    return commitHere(appointments, {
      action: 'appointment.status',
      entityType: 'appointment',
      entityId: action.id,
      summary: `Appointment ${stamp(target.startsAt)} → ${action.status.replace('_', ' ')}.`,
    })
  }
  if (action.type === 'walkIn') {
    if (!data.patients.some((patient) => patient.id === action.patientId)) {
      return rejectHere('patient.not_found', 'That patient no longer exists — the walk-in cannot be added.')
    }
    const appointment: Appointment = {
      id: ports.id.newId(),
      patientId: action.patientId,
      // Clinic-offset stamp, not UTC: the waiting board buckets by clinic day (BUG-13).
      startsAt: clinicNowIso(),
      durationMin: 30,
      reason: action.reason || 'Walk-in',
      vetName: '',
      status: 'checked_in',
      version: 1,
    }
    return commitHere({ ...data, appointments: [...data.appointments, appointment] }, {
      action: 'appointment.walk_in',
      entityType: 'appointment',
      entityId: appointment.id,
      summary: `Walk-in added to the waiting queue.`,
    })
  }
  if (action.type === 'startEncounter') {
    const appointment = data.appointments.find((a) => a.id === action.appointmentId)
    if (!appointment) return rejectHere('appointment.not_found', 'That appointment no longer exists.')
    if (appointment.status !== 'booked' && appointment.status !== 'checked_in') {
      return rejectHere('appointment.not_startable', 'Only booked or checked-in appointments can start a visit.')
    }
    const patient = data.patients.find((p) => p.id === appointment.patientId)
    if (!patient) return rejectHere('patient.not_found', 'That patient no longer exists — the visit cannot start.')
    const visit = newVisit(ports.id.newId(), patient.id, ports.clock.now().toISOString())
    visit.appointmentId = appointment.id
    const nextData: ClinicState = {
      ...patchAppointment(data, appointment.id, { status: 'in_consult' }),
      visits: [visit, ...data.visits],
    }
    const committed = commitHere(nextData, {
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
      return rejectHere('patient.not_found', 'That patient no longer exists — the visit cannot start.')
    }
    return commitHere({ ...data, visits: [action.visit, ...data.visits] }, {
      action: 'visit.start',
      entityType: 'visit',
      entityId: action.visit.id,
      summary: 'Opened a new visit.',
    })
  }
  if (action.type === 'visitPatch') {
    const visit = data.visits.find((v) => v.id === action.visitId)
    if (!visit) return rejectHere('visit.not_found', 'That visit no longer exists.')
    // Encounters stay editable — corrections happen in place. Draft section
    // edits are not audited (every keystroke would flood the trail);
    // visit.start is the recorded event.
    return { ...store, session: { ...store.session, lastRejection: undefined, syncDirty: true }, data: mapVisit(data, action.visitId, (v) => ({ ...v, ...action.patch })) }
  }
  if (action.type === 'visitDiscard') {
    const visit = data.visits.find((v) => v.id === action.visitId)
    if (!visit) return rejectHere('visit.not_found', 'That visit no longer exists.')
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
      return rejectHere('patient.not_found', 'That patient no longer exists — the attachment was not saved.')
    }
    // The same photo retried (identical content hash) never duplicates.
    if (action.attachment.contentHash && data.attachments.some((a) => a.contentHash === action.attachment.contentHash && a.patientId === action.attachment.patientId)) {
      return rejectHere('attachment.duplicate', 'This exact file is already attached to this patient — nothing was duplicated.')
    }
    return commitHere({ ...data, attachments: [...data.attachments, action.attachment] }, {
      action: 'attachment.add',
      entityType: 'attachment',
      entityId: action.attachment.id,
      summary: `Attached ${action.attachment.kind} "${action.attachment.caption || 'untitled'}".`,
    })
  }
  if (action.type === 'attachmentRemove') {
    const attachment = data.attachments.find((a) => a.id === action.id)
    if (!attachment) return rejectHere('attachment.not_found', 'That attachment no longer exists.')
    return commitHere({ ...data, attachments: data.attachments.filter((a) => a.id !== action.id) }, {
      action: 'attachment.remove',
      entityType: 'attachment',
      entityId: action.id,
      summary: `Removed attachment "${attachment.caption || 'untitled'}".`,
    })
  }
  if (action.type === 'syncConfigure') {
    const url = action.url.trim()
    if (!/^https?:\/\/\S+$/i.test(url)) {
      return rejectHere('sync.invalid_url', 'Enter the sync server address starting with http:// or https://.')
    }
    // Connecting always uploads the local document, even when this device has
    // made no edit yet: the server may be empty, or hold another device's copy
    // (which arrives as a conflict rather than a silent overwrite). Editing an
    // existing connection — a renamed device, a new token — changes nothing
    // in the document, so it does not mark the document dirty. But pointing
    // at a DIFFERENT server (or clinic) invalidates what the old server
    // acknowledged: forget its version and push afresh (BUG-12) — otherwise
    // this device reports "up to date" against an empty new server.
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
    // A revoked device is refused by the server until an administrator acts;
    // retrying on every trigger would only repeat the refusal.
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
    const settled: Session = { ...session, syncResolution: undefined, syncError: undefined, syncConflict: undefined }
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
