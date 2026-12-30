import { createEmptyPharmacyState, type PharmacyState } from '@/shared/domain/pharmacy-document'
import { parsePharmacyState } from '@clinic-core/validation/parse'
import { createDocumentPersistence, type SaveResult } from './persistence'

export { parsePharmacyState }

/**
 * Persistence seam for the pharmacy document. It is deliberately separate
 * from the clinic's: its own SQLite row on the desktop (`pharmacy_state`),
 * its own IndexedDB database in the browser, and its own localStorage
 * fallback. The two systems can be backed up, synced or reset independently.
 */

/** The document to boot with when nothing valid is persisted. */
export const initialPharmacyDocument = createEmptyPharmacyState

export type PharmacySaveResult = SaveResult

const pharmacyPersistence = createDocumentPersistence<PharmacyState>({
  idbName: 'vetcare-pharmacy-document',
  legacyStorageKey: 'vetcare:pharmacy-state:v1',
  tauriLoadCommand: 'pharmacy_state_load_command',
  tauriSaveCommand: 'pharmacy_state_save_command',
  parse: parsePharmacyState,
})

export const loadPharmacyState = pharmacyPersistence.load

export const savePharmacyState = (data: PharmacyState, onResult?: PharmacySaveResult): void => {
  pharmacyPersistence.save(data, onResult)
}
