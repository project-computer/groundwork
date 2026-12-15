import type { ClinicState } from '@clinic-core/domain/types'
import { PHARMACY_STATE_COLLECTIONS, type PharmacyState } from '@clinic-core/domain/pharmacy-document'
import { parseClinicState, parsePharmacyState } from '@clinic-core/validation/parse'
import type { SyncAdapter } from '@clinic-core/sync/engine'

/**
 * Pharmacy sync envelope (same shape as desktop): the sync protocol carries
 * clinic-shaped documents, so the pharmacy identity rides in `clinic`, the
 * clinic collections stay empty, and the whole pharmacy document travels
 * under `pharmacy`. The server stores it as its own tenant.
 */
export const toPharmacyEnvelope = (document: PharmacyState): ClinicState & { pharmacy: PharmacyState } => ({
  clinic: {
    id: document.pharmacy.id,
    name: document.pharmacy.name,
    timezone: document.pharmacy.timezone,
    currency: document.pharmacy.currency,
    setupComplete: document.pharmacy.setupComplete ?? true,
  },
  owners: [],
  patients: [],
  appointments: [],
  visits: [],
  attachments: [],
  audit: document.audit,
  pharmacy: document,
})

export const pharmacySyncAdapter: SyncAdapter<PharmacyState> = {
  describe: (document) => ({
    id: document.pharmacy.id,
    name: document.pharmacy.name,
    payload: toPharmacyEnvelope(document),
    empty: PHARMACY_STATE_COLLECTIONS.every((key) => document[key].length === 0),
  }),
  read: (payload) => {
    const parsed = parseClinicState(payload) as (ClinicState & { pharmacy?: unknown }) | null
    return parsePharmacyState(parsed?.pharmacy)
  },
}
