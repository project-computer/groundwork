import type { PullResponse } from '@vetcare/api-client'
import {
  SEXES,
  SPECIES,
  type Attachment,
  type ClinicState,
  type Diagnosis,
  type Owner,
  type Patient,
  type Prescription,
  type Sex,
  type Species,
  type Visit,
  type VisitAmendment,
} from '../domain/types'

/**
 * Applies a server pull (sequence-cursor entities) onto the local document.
 * The server is authoritative for pulled rows; local-only modules
 * (appointments, audit, pharmacy, clinic profile) are untouched. Pulled rows
 * are merged by client UUID so repeated pulls and overlap with local edits
 * never duplicate a record.
 */

const speciesByLower = new Map(SPECIES.map((species) => [species.toLowerCase(), species]))
const sexByLower = new Map(SEXES.map((sex) => [sex.toLowerCase(), sex]))

const toSpecies = (value: string): Species => speciesByLower.get(value.trim().toLowerCase()) ?? 'Other'
const toSex = (value: string): Sex => sexByLower.get(value.trim().toLowerCase()) ?? 'Unknown'

const text = (value: unknown): string => (typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '')

const vitalsFrom = (raw: unknown): Omit<Visit['pe'], 'notes'> => {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
  return {
    weightKg: text(source.weightKg ?? source.weight_kg),
    tempC: text(source.tempC ?? source.temp_c),
    heartRate: text(source.heartRate ?? source.heart_rate),
    respRate: text(source.respRate ?? source.resp_rate),
  }
}

export const diagnosesFrom = (raw: unknown): Diagnosis[] => {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((item) => {
    if (!item || typeof item !== 'object') return []
    const row = item as Record<string, unknown>
    if (typeof row.id !== 'string' || typeof row.description !== 'string') return []
    return [{ id: row.id, description: row.description, status: row.status === 'confirmed' ? ('confirmed' as const) : ('provisional' as const) }]
  })
}

const mergeCollection = <T extends { id: string }>(existing: T[], next: Map<string, T>): T[] => {
  const seen = new Set<string>()
  const result: T[] = []
  for (const item of existing) {
    const updated = next.get(item.id)
    if (updated === undefined) continue
    result.push(updated)
    seen.add(item.id)
  }
  for (const [id, item] of next) {
    if (!seen.has(id)) result.push(item)
  }
  return result
}

const mergeVisitRows = <R extends { visit_id: string }>(
  visits: Map<string, Visit>,
  rows: R[],
  apply: (visit: Visit, rows: R[]) => Visit,
): void => {
  const byVisit = new Map<string, R[]>()
  for (const row of rows) {
    if (!visits.has(row.visit_id)) continue
    const list = byVisit.get(row.visit_id) ?? []
    list.push(row)
    byVisit.set(row.visit_id, list)
  }
  for (const [visitId, list] of byVisit) {
    const visit = visits.get(visitId)
    if (visit) visits.set(visitId, apply(visit, list))
  }
}

export const applyPullResponse = (state: ClinicState, response: PullResponse): ClinicState => {
  const owners = new Map(state.owners.map((owner) => [owner.id, owner]))
  for (const remote of response.owners) {
    const previous = owners.get(remote.id)
    const next: Owner = {
      id: remote.id,
      name: remote.name,
      phone: remote.phone,
      email: remote.email ?? undefined,
      address: remote.address ?? undefined,
      version: previous?.version ?? 1,
      updatedAt: remote.updated_at,
    }
    owners.set(remote.id, next)
  }

  const patients = new Map(state.patients.map((patient) => [patient.id, patient]))
  for (const remote of response.patients) {
    const previous = patients.get(remote.id)
    const next: Patient = {
      id: remote.id,
      ownerId: remote.owner_id,
      mrn: remote.mrn,
      name: remote.name,
      species: toSpecies(remote.species),
      breed: remote.breed ?? '',
      sex: remote.sex ? toSex(remote.sex) : 'Unknown',
      birthDate: remote.birth_date ?? '',
      weightKg: remote.weight_kg ?? undefined,
      microchip: remote.microchip ?? undefined,
      allergies: Array.isArray(remote.allergies) ? remote.allergies : [],
      medicalAlerts: Array.isArray(remote.medical_alerts) ? remote.medical_alerts : [],
      diagnoses: diagnosesFrom(remote.diagnoses),
      version: previous?.version ?? 1,
      updatedAt: remote.updated_at,
    }
    patients.set(remote.id, next)
  }

  const visits = new Map(state.visits.map((visit) => [visit.id, visit]))
  for (const remote of response.visits) {
    const previous = visits.get(remote.id)
    const next: Visit = {
      id: remote.id,
      patientId: remote.patient_id,
      ...(previous?.appointmentId ? { appointmentId: previous.appointmentId } : {}),
      openedAt: remote.opened_at,
      cc: remote.cc,
      hx: remote.hx,
      pe: { ...vitalsFrom(remote.pe_vitals), notes: remote.pe_notes },
      assessment: { notes: remote.assessment, diagnoses: diagnosesFrom(remote.diagnoses) },
      tx: previous?.tx ?? { items: [] },
      rx: previous?.rx ?? { items: [] },
      plan: { text: remote.plan, ...(remote.follow_up_date ? { followUpDate: remote.follow_up_date } : {}) },
      status: remote.status === 'finalized' ? 'finalized' : 'draft',
      ...(remote.finalized_at ? { finalizedAt: remote.finalized_at } : {}),
      amendments: previous?.amendments ?? [],
      version: remote.version,
      updatedAt: remote.updated_at,
    }
    visits.set(remote.id, next)
  }

  mergeVisitRows(visits, response.treatments, (visit, rows) => {
    let items = [...visit.tx.items]
    for (const row of rows) {
      if (row.deleted_at !== null) {
        items = items.filter((item) => item.id !== row.id)
        continue
      }
      const next = { id: row.id, description: row.name }
      const index = items.findIndex((item) => item.id === row.id)
      if (index >= 0) items[index] = next
      else items.push(next)
    }
    return { ...visit, tx: { items } }
  })

  mergeVisitRows(visits, response.prescriptions, (visit, rows) => {
    let items = [...visit.rx.items]
    for (const row of rows) {
      if (row.deleted_at !== null) {
        items = items.filter((item) => item.id !== row.id)
        continue
      }
      const next: Prescription = {
        id: row.id,
        medication: row.medication,
        dose: row.dose,
        route: row.route,
        frequency: row.frequency,
        duration: row.duration,
        quantity: row.quantity || undefined,
        instructions: row.instructions || undefined,
      }
      const index = items.findIndex((item) => item.id === row.id)
      if (index >= 0) items[index] = next
      else items.push(next)
    }
    return { ...visit, rx: { items } }
  })

  for (const remote of response.amendments) {
    const visit = visits.get(remote.visit_id)
    if (!visit) continue
    const amendments: VisitAmendment[] = visit.amendments ?? []
    if (amendments.some((amendment) => amendment.id === remote.id)) continue
    const next: VisitAmendment = {
      id: remote.id,
      visitId: remote.visit_id,
      authorId: remote.author_id,
      reason: remote.reason,
      content: remote.content,
      createdAt: remote.created_at,
    }
    visits.set(remote.visit_id, { ...visit, amendments: [...amendments, next] })
  }

  const attachments = new Map(state.attachments.map((attachment) => [attachment.id, attachment]))
  for (const remote of response.attachments) {
    const previous = attachments.get(remote.id)
    const keepLocal = previous !== undefined && (previous.storage === 'local-idb' || previous.storage === 'local-file')
    const next: Attachment = {
      id: remote.id,
      patientId: remote.patient_id,
      visitId: remote.visit_id ?? undefined,
      kind: remote.media_type === 'photo' ? 'photo' : 'document',
      caption: remote.caption,
      mime: remote.mime_type || (remote.media_type === 'photo' ? 'image/jpeg' : remote.media_type === 'audio' ? 'audio/mp4' : 'application/octet-stream'),
      bytes: remote.byte_size ?? previous?.bytes ?? 0,
      storage: keepLocal ? previous.storage : 'cloud',
      storageKey: keepLocal ? previous.storageKey : undefined,
      contentHash: remote.content_hash ?? previous?.contentHash,
      createdAt: remote.created_at,
      uploadStatus: 'uploaded',
      updatedAt: remote.updated_at,
    }
    attachments.set(remote.id, next)
  }

  return {
    ...state,
    owners: mergeCollection(state.owners, owners),
    patients: mergeCollection(state.patients, patients),
    visits: mergeCollection(state.visits, visits),
    attachments: mergeCollection(state.attachments, attachments),
  }
}
