import { createContext, useContext, useMemo, type ReactNode } from 'react'
import { initialPharmacyDocument, loadPharmacyState, parsePharmacyState, savePharmacyState } from '@/shared/api/pharmacy-persistence'
import type { PharmacyState } from '@/shared/domain/pharmacy-document'
import { initialPharmacySession, pharmacyReducer, type PharmacyAction, type PharmacyStore } from './pharmacy-reducer'
import { usePersistentStore, type DispatchVerdict, type SaveStatusPatch } from './use-persistent-store'

export { initialPharmacySession, pharmacyReducer, type PharmacyAction, type PharmacyStore, type StockAdjustmentKind } from './pharmacy-reducer'

/**
 * The pharmacy system's store. It is completely separate from the clinic's:
 * its own document, reducer, persistence and audit trail. The shell renders
 * it as a workspace, but no pharmacy record ever enters the clinic document.
 *
 * Pharmacy and billing stay local-only at go-live (ADR-0051): the store
 * saves to this device and does not sync with the clinic server.
 */

interface PharmacyContextValue extends PharmacyStore {
  hydrated: boolean
  dispatch: (action: PharmacyAction) => DispatchVerdict
}

const createInitialStore = (): PharmacyStore => ({ data: initialPharmacyDocument(), session: initialPharmacySession })
const sessionAction = (patch: SaveStatusPatch): PharmacyAction => ({ type: 'session', patch })
const hydrateAction = (state: PharmacyState | null, staged: PharmacyState | null): PharmacyAction => ({
  type: 'hydrate',
  data: staged ?? state ?? initialPharmacyDocument(),
})

const PharmacyContext = createContext<PharmacyContextValue>({
  ...createInitialStore(),
  hydrated: false,
  dispatch: () => ({ accepted: true }),
})

const SAVE_DEBOUNCE_MS = 400

/** Synchronous page-hide journal key (BUG-18, pharmacy parity with the clinic store). */
const PHARMACY_DRAFT_STAGING_KEY = 'vetcare-pharmacy-draft-staging'

export const PharmacyProvider = ({ children }: { children: ReactNode }) => {
  const { store, hydrated, dispatch } = usePersistentStore({
    reducer: pharmacyReducer,
    createInitialStore,
    load: loadPharmacyState,
    save: savePharmacyState,
    parseStaged: parsePharmacyState,
    stagingKey: PHARMACY_DRAFT_STAGING_KEY,
    debounceMs: SAVE_DEBOUNCE_MS,
    sessionAction,
    hydrateAction,
  })
  const value = useMemo(() => ({ ...store, hydrated, dispatch }), [store, hydrated, dispatch])
  return <PharmacyContext.Provider value={value}>{children}</PharmacyContext.Provider>
}

export const usePharmacy = () => useContext(PharmacyContext)
