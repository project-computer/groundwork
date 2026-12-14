import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react'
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
import { formatMrn } from '@/shared/lib/format'
import { clinicNowIso } from '@/shared/lib/schedule'
import type { Appointment, AppointmentStatus, Attachment, AuditEvent, ClinicState, Owner, Patient, Visit } from '@/shared/domain/types'
import { newVisit } from '@/shared/domain/types'
import { CLINIC_STATE_COLLECTIONS } from '@/shared/domain/types'
import { normalizeDate, normalizeSex, normalizeSpecies, type ImportReport, type ImportRow, type ImportSkipped } from '@/shared/domain/import'
import { sha256Hex } from '@/shared/lib/hash'
import { decodeText } from '@/shared/lib/import/decode'
import { parseSpreadsheet } from '@/shared/lib/import/spreadsheet'
import { runSync, type SyncAdapter, type SyncOutcome, type SyncResolution, type SyncStatus } from './sync'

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

/** How the clinic document travels through the shared sync protocol. */
export const clinicSyncAdapter: SyncAdapter<ClinicState> = {
  describe: (document) => ({
    id: document.clinic.id,
    name: document.clinic.name,
    payload: document,
    empty: CLINIC_STATE_COLLECTIONS.every((key) => document[key].length === 0),
  }),
  read: parseClinicState,
}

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
const reject = (store: Store, code: string, message: string): Store => ({
  ...store,
  session: { ...store.session, lastRejection: { code, message, at: now() } },
})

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
      // A restore replaces the document wholesale, so whatever the server acknowledged for the old lineage no longer describes this copy: it must be pushed (BUG-01), never reported up-to-date.
      session: { ...session, view: 'patients', patientId: undefined, visitId: undefined, profileTab: undefined, saveStatus: 'idle', lastRejection: undefined, syncDirty: true },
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
        } else if (visits.some((visit) => visit.patientId === patientId && visit.openedAt.slice(0, 10) === openedAt.slice(0, 10) && visit.cc.trim() === note)) {
          // Re-importing the same file adds nothing (BUG-06): an identical
          // visit (same patient, day and note) already exists.
          report.visitsSkipped += 1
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
      visitsSkipped: 0,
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
    if (!action.patient.name?.trim()) {
      return reject(store, 'patient.name_required', 'Give the patient a name.')
    }
    if (action.patient.id && data.patients.some((patient) => patient.id === action.patient.id)) {
      return reject(store, 'patient.duplicate_id', 'A patient with that id already exists.')
    }
    if (action.patient.mrn && data.patients.some((patient) => patient.mrn === action.patient.mrn)) {
      return reject(store, 'patient.duplicate_mrn', 'A patient with that MRN already exists.')
    }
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
    if (action.patch.name !== undefined && !action.patch.name.trim()) {
      return reject(store, 'patient.name_required', 'Give the patient a name.')
    }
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
    const transitions: Record<AppointmentStatus, AppointmentStatus[]> = {
      booked: ['checked_in', 'cancelled', 'no_show'],
      checked_in: ['in_consult', 'cancelled', 'no_show'],
      in_consult: ['completed', 'cancelled'],
      completed: [],
      cancelled: [],
      no_show: [],
    }
    if (!transitions[target.status].includes(action.status)) {
      return reject(store, 'appointment.invalid_transition', `A ${target.status.replace('_', ' ')} appointment cannot become ${action.status.replace('_', ' ')}.`)
    }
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
      // Clinic-offset stamp, not UTC: the waiting board buckets by clinic day (BUG-13).
      startsAt: clinicNowIso(),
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
  if (action.type === 'syncConfigure') {
    const url = action.url.trim()
    if (!/^https?:\/\/\S+$/i.test(url)) {
      return reject(store, 'sync.invalid_url', 'Enter the sync server address starting with http:// or https://.')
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

/**
 * Synchronous page-hide journal (BUG-18): the pending document is written
 * to localStorage on `pagehide` (atomic, unlike starting an async
 * IndexedDB put during unload) and replayed into the store on boot when
 * the debounced save never landed. Cleared when a save completes.
 */
const DRAFT_STAGING_KEY = 'vetcare-clinic-draft-staging'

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
  // Eagerly tracked dispatch: the next state is computed synchronously so
  // `latest` is current the instant an action lands — a burst typed and
  // immediately closed is already visible to the page-hide flush (BUG-18),
  // without writing refs during render.
  const trackedDispatch = useCallback((action: Action) => {
    latest.current = reducer(latest.current, action)
    dispatch(action)
  }, [])
  // The last document known to be durably saved; the flush journals only
  // when the live document differs from it.
  const lastSaved = useRef<ClinicState | null>(null)
  // Last sync connection identity seen this session, for BUG-12 meta resets.
  const syncIdentity = useRef<string | null>(null)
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
      // Replay a page-hide journal whose debounced save never landed (BUG-18).
      let staged: ClinicState | null = null
      try {
        const raw = window.localStorage.getItem(DRAFT_STAGING_KEY)
        if (raw) {
          window.localStorage.removeItem(DRAFT_STAGING_KEY)
          staged = parseClinicState(JSON.parse(raw) as unknown)
        }
      } catch {
        staged = null
      }
      lastSaved.current = state
      // A change that never reached the server before the app closed is still pending.
      dispatch({ type: 'hydrate', data: staged ?? state ?? initialDocument(), syncConfig: loadSyncConfig(), unsynced: meta.dirty || staged !== null, deviceId: meta.deviceId })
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

  // Re-pointing the connection at a different server/clinic invalidates the
  // persisted bookkeeping for the old one (BUG-12, meta side): forget its
  // version and mark dirty so the local document is pushed to the new server.
  useEffect(() => {
    if (!hydrated) return
    const config = store.session.syncConfig
    if (!config) return
    const identity = `${config.url}\n${config.clinicId ?? ''}`
    if (syncIdentity.current !== null && identity !== syncIdentity.current && syncMeta.current) {
      syncMeta.current = { ...syncMeta.current, serverVersion: 0, dirty: true }
      saveSyncMeta(syncMeta.current)
    }
    syncIdentity.current = identity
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
        lastSaved.current = store.data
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
    void runSync({ config, meta, document: sent, dirty, online: navigator.onLine, resolution: session.syncResolution, adapter: clinicSyncAdapter }).then((result) => {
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
      const data = latest.current.data
      if (data === lastSaved.current) return
      // Journal synchronously first: an async IndexedDB put started during
      // unload may never run, and saveStatus itself lags a render (BUG-18).
      try {
        window.localStorage.setItem(DRAFT_STAGING_KEY, JSON.stringify(data))
      } catch {
        // Quota/full: fall through to the best-effort async save below.
      }
      saveState(data, () => {})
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

  const value = useMemo(() => ({ ...store, hydrated, dispatch: trackedDispatch }), [store, hydrated, trackedDispatch])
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
