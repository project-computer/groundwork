import { createContext, useContext, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react'
import { initialDocument, loadState, saveState } from './persistence'
import { formatMrn } from './format'
import type { Appointment, AppointmentStatus, Attachment, AuditEvent, ClinicState, Owner, Patient, Visit } from './types'
import { newVisit } from './types'

/**
 * Domain + orchestration: every mutation flows through the reducer, and the
 * whole document is persisted atomically after each change (SQLite on the
 * desktop, localStorage on the web). The UI never writes state, SQL or files
 * directly — it dispatches, and the store reports save state honestly
 * (draft → saving → saved / failed) so the clinic always knows whether their
 * work is on disk.
 */

export type View = 'patients' | 'visits' | 'appointments' | 'settings'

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
}

/** One reducer step: the clinic document plus its session. */
export interface Store {
  data: ClinicState
  session: Session
}

export const initialSession: Session = { view: 'patients', saveStatus: 'idle' }

const uid = () => crypto.randomUUID()
const now = () => new Date().toISOString()

export type Action =
  | { type: 'session'; patch: Partial<Session> }
  | { type: 'hydrate'; data: ClinicState }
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
  | { type: 'visitPatch'; visitId: string; patch: Partial<Omit<Visit, 'id' | 'patientId' | 'status' | 'openedAt' | 'finalizedAt' | 'version'>> }
  | { type: 'visitFinalize'; visitId: string }
  | { type: 'visitDiscard'; visitId: string }
  | { type: 'attachmentAdd'; attachment: Attachment }
  | { type: 'attachmentRemove'; id: string }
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
    session: { ...store.session, lastRejection: undefined },
    data: { ...data, audit: [event, ...data.audit] },
  }
}

/** Next MRN sequence for the current year: highest existing + 1. */
const nextMrn = (patients: Patient[]): string => {
  const year = new Date().getFullYear()
  const prefix = `PT-${year}-`
  const max = patients.reduce((sequence, patient) => {
    if (!patient.mrn?.startsWith(prefix)) return sequence
    const tail = Number(patient.mrn.slice(prefix.length))
    return Number.isFinite(tail) ? Math.max(sequence, tail) : sequence
  }, 0)
  return formatMrn(max + 1, year)
}

const mapVisit = (data: ClinicState, id: string, fn: (visit: Visit) => Visit): ClinicState => ({
  ...data,
  visits: data.visits.map((visit) => (visit.id === id ? { ...fn(visit), version: visit.version + 1 } : visit)),
})

/**
 * The reducer is the only writer of the clinic document and the place where
 * every invariant lives: finalized visits are read-only, drafts are freely
 * editable, MRNs are unique per year. Disabled buttons are presentation
 * only; enforcement happens here and is explained via `lastRejection`.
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
    return { data: action.data, session: { ...session, saveStatus: 'idle' } }
  }
  if (action.type === 'clinicUpdate') {
    return commit(store, { ...data, clinic: { ...data.clinic, ...action.patch } }, {
      action: 'clinic.update',
      entityType: 'clinic',
      entityId: data.clinic.id,
      summary: 'Updated the clinic profile.',
    })
  }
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
      summary: `Booked ${action.appointment.startsAt.slice(0, 16).replace('T', ' ')} — ${action.appointment.reason || 'consultation'}.`,
    })
  }
  if (action.type === 'rescheduleAppointment') {
    const target = data.appointments.find((appointment) => appointment.id === action.id)
    if (!target) return reject(store, 'appointment.not_found', 'That appointment no longer exists.')
    if (target.status === 'completed' || target.status === 'cancelled' || target.status === 'no_show') {
      return reject(store, 'appointment.not_reschedulable', `A ${target.status.replace('_', ' ')} appointment cannot be rescheduled.`)
    }
    const appointments = data.appointments.map((appointment) =>
      appointment.id === action.id
        ? { ...appointment, startsAt: action.startsAt, durationMin: action.durationMin ?? appointment.durationMin, version: appointment.version + 1 }
        : appointment,
    )
    return commit(store, { ...data, appointments }, {
      action: 'appointment.reschedule',
      entityType: 'appointment',
      entityId: action.id,
      summary: `Rescheduled to ${action.startsAt.slice(0, 16).replace('T', ' ')}.`,
    })
  }
  if (action.type === 'setAppointmentStatus') {
    const target = data.appointments.find((appointment) => appointment.id === action.id)
    if (!target) return reject(store, 'appointment.not_found', 'That appointment no longer exists.')
    const appointments = data.appointments.map((appointment) =>
      appointment.id === action.id ? { ...appointment, status: action.status, version: appointment.version + 1 } : appointment,
    )
    return commit(store, { ...data, appointments }, {
      action: 'appointment.status',
      entityType: 'appointment',
      entityId: action.id,
      summary: `Appointment ${target.startsAt.slice(0, 16).replace('T', ' ')} → ${action.status.replace('_', ' ')}.`,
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
      ...data,
      visits: [visit, ...data.visits],
      appointments: data.appointments.map((a) =>
        a.id === appointment.id ? { ...a, status: 'in_consult', version: a.version + 1 } : a,
      ),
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
      summary: 'Opened a new visit (draft).',
    })
  }
  if (action.type === 'visitPatch') {
    const visit = data.visits.find((v) => v.id === action.visitId)
    if (!visit) return reject(store, 'visit.not_found', 'That visit no longer exists.')
    if (visit.status === 'finalized') {
      return reject(store, 'visit.finalized_readonly', 'This visit is finalized and read-only — record a correction in a new visit.')
    }
    // Draft section edits are not audited (every keystroke would flood the
    // trail); visit.start and visit.finalize are the recorded events.
    return { ...store, session: { ...store.session, lastRejection: undefined }, data: mapVisit(data, action.visitId, (v) => ({ ...v, ...action.patch })) }
  }
  if (action.type === 'visitFinalize') {
    const visit = data.visits.find((v) => v.id === action.visitId)
    if (!visit) return reject(store, 'visit.not_found', 'That visit no longer exists.')
    if (visit.status === 'finalized') {
      return reject(store, 'visit.already_finalized', 'This visit is already finalized.')
    }
    return commit(
      store,
      {
        ...data,
        // Finalizing the encounter completes its appointment too — the day
        // board and the medical record agree without a second step.
        visits: mapVisit(data, action.visitId, (v) => ({ ...v, status: 'finalized', finalizedAt: now() })).visits,
        appointments: visit.appointmentId
          ? data.appointments.map((a) => (a.id === visit.appointmentId && a.status === 'in_consult' ? { ...a, status: 'completed', version: a.version + 1 } : a))
          : data.appointments,
      },
      {
        action: 'visit.finalize',
        entityType: 'visit',
        entityId: action.visitId,
        summary: 'Finalized the clinical encounter.',
      },
    )
  }
  if (action.type === 'visitDiscard') {
    const visit = data.visits.find((v) => v.id === action.visitId)
    if (!visit) return reject(store, 'visit.not_found', 'That visit no longer exists.')
    if (visit.status === 'finalized') {
      return reject(store, 'visit.finalized_readonly', 'A finalized record cannot be discarded — it is part of the medical history.')
    }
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
      { action: 'visit.discard', entityType: 'visit', entityId: action.visitId, summary: 'Discarded a draft visit.' },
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

export const ClinicProvider = ({ children }: { children: ReactNode }) => {
  const [store, dispatch] = useReducer(reducer, { data: initialDocument(), session: initialSession })
  const [hydrated, setHydrated] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Latest data + save status for the page-hide flush (kept out of effect deps).
  const latest = useRef<{ data: ClinicState; status: Session['saveStatus'] }>({ data: store.data, status: initialSession.saveStatus })
  latest.current = { data: store.data, status: store.session.saveStatus }

  // Restore the persisted document before the first paint of clinic data —
  // the boot screen holds until this resolves (ADR 0012).
  useEffect(() => {
    let alive = true
    void loadState().then((state) => {
      if (!alive) return
      dispatch({ type: 'hydrate', data: state ?? initialDocument() })
      setHydrated(true)
    })
    return () => {
      alive = false
    }
  }, [])

  // Persist every committed document change (debounced). The session is
  // intentionally not a dependency: save-state updates never re-trigger.
  useEffect(() => {
    if (!hydrated) return
    if (timer.current) clearTimeout(timer.current)
    dispatch({ type: 'session', patch: { saveStatus: 'saving' } })
    timer.current = setTimeout(() => {
      timer.current = null
      saveState(store.data, (error) => {
        if (error) {
          dispatch({ type: 'session', patch: { saveStatus: 'failed', saveError: error } })
        } else {
          dispatch({ type: 'session', patch: { saveStatus: 'saved', savedAt: now(), saveError: undefined } })
        }
      })
    }, SAVE_DEBOUNCE_MS)
    return () => {
      if (timer.current) clearTimeout(timer.current)
    }
  }, [store.data, hydrated])

  // Drafts must be recoverable when the app closes (design-plan §4): a page
  // hide (tab close, window close, navigation) flushes the pending write
  // instead of waiting out the debounce window.
  useEffect(() => {
    const flush = () => {
      if (latest.current.status === 'saving') {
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
