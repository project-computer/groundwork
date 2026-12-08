/**
 * The document guard, a port of `validate_document` in
 * `apps/sync-server/src/lib.rs` (and `isClinicState` in the clinic app).
 *
 * The Rust server pins its full collection list to
 * `fixtures/clinic-document.json`. The Worker checks the stable P0 core and
 * then requires every other collection to be an array too, so a document from
 * a newer clinic version (pharmacy today, more later) still syncs without a
 * Worker deploy, while a malformed collection is refused.
 */

export const CORE_COLLECTIONS = [
  'owners',
  'patients',
  'appointments',
  'visits',
  'attachments',
  'audit',
] as const

/** The document as the clinic app sends it; extra collections are allowed. */
export interface ClinicDocument {
  clinic: Record<string, unknown>
  owners: unknown[]
  patients: unknown[]
  appointments: unknown[]
  visits: unknown[]
  attachments: unknown[]
  audit: unknown[]
  [key: string]: unknown
}

export const validateDocument = (document: unknown, clinicId: string): string | null => {
  if (!document || typeof document !== 'object' || Array.isArray(document)) {
    return 'document must be a JSON object'
  }
  const object = document as Record<string, unknown>
  const clinic = object.clinic
  if (!clinic || typeof clinic !== 'object' || Array.isArray(clinic)) {
    return 'document.clinic is required'
  }
  const id = (clinic as Record<string, unknown>).id
  if (typeof id !== 'string' || !id) return 'document.clinic.id is required'
  if (id !== clinicId) return 'document.clinic.id does not match clinicId'

  for (const key of CORE_COLLECTIONS) {
    if (!Array.isArray(object[key])) return `document.${key} is required`
  }
  for (const [key, value] of Object.entries(object)) {
    if (key === 'clinic' || key === '$comment') continue
    if (!Array.isArray(value)) return `document.${key} must be an array`
  }
  return null
}
