import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { initialPharmacyDocument, loadPharmacyState, parsePharmacyState, savePharmacyState } from '@/shared/api/pharmacy-persistence'
import type { PharmacyState } from '@/shared/domain/pharmacy-document'
import { initialPharmacySession, pharmacyReducer, type PharmacyAction, type PharmacyStore } from './pharmacy-reducer'

export { initialPharmacySession, pharmacyReducer, type PharmacyAction, type PharmacyStore, type StockAdjustmentKind } from './pharmacy-reducer'

const now = () => new Date().toISOString()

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
  dispatch: (action: PharmacyAction) => void
}

const PharmacyContext = createContext<PharmacyContextValue>({
  data: initialPharmacyDocument(),
  session: initialPharmacySession,
  hydrated: false,
  dispatch: () => {},
})

const SAVE_DEBOUNCE_MS = 400

/** Synchronous page-hide journal key (BUG-18, pharmacy parity with the clinic store). */
const PHARMACY_DRAFT_STAGING_KEY = 'vetcare-pharmacy-draft-staging'

export const PharmacyProvider = ({ children }: { children: ReactNode }) => {
  // Commit a single reducer call (see ClinicProvider): the pharmacy reducer
  // generates ids/timestamps, so React must not invoke it a second time.
  const [store, setStore] = useState<PharmacyStore>({ data: initialPharmacyDocument(), session: initialPharmacySession })
  const [hydrated, setHydrated] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  // The latest store for callbacks (kept out of effect deps; updated
  // synchronously whenever a reducer result is committed).
  const latest = useRef<PharmacyStore>(store)
  // Eagerly tracked dispatch (BUG-18, clinic parity): `latest` is current
  // the instant an action lands, without writing refs during render.
  const trackedDispatch = useCallback((action: PharmacyAction) => {
    const before = latest.current
    const after = pharmacyReducer(before, action)
    if (after === before) return
    latest.current = after
    setStore(after)
  }, [])
  const lastSaved = useRef<PharmacyState | null>(null)

  useEffect(() => {
    let alive = true
    void loadPharmacyState().then((state) => {
      if (!alive) return
      // Replay a page-hide journal whose debounced save never landed (BUG-18).
      let staged: PharmacyState | null = null
      try {
        const raw = window.localStorage.getItem(PHARMACY_DRAFT_STAGING_KEY)
        if (raw) {
          window.localStorage.removeItem(PHARMACY_DRAFT_STAGING_KEY)
          staged = parsePharmacyState(JSON.parse(raw) as unknown)
        }
      } catch {
        staged = null
      }
      lastSaved.current = state
      trackedDispatch({ type: 'hydrate', data: staged ?? state ?? initialPharmacyDocument() })
      setHydrated(true)
    })
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    if (!hydrated) return
    if (timer.current) clearTimeout(timer.current)
    trackedDispatch({ type: 'session', patch: { saveStatus: 'saving' } })
    timer.current = setTimeout(() => {
      timer.current = null
      // The effect re-runs on every data change, so this is always the latest document.
      savePharmacyState(store.data, (error) => {
        if (error) {
          trackedDispatch({ type: 'session', patch: { saveStatus: 'failed', saveError: error } })
          return
        }
        lastSaved.current = store.data
        trackedDispatch({ type: 'session', patch: { saveStatus: 'saved', savedAt: now(), saveError: undefined } })
      })
    }, SAVE_DEBOUNCE_MS)
    return () => {
      if (timer.current) clearTimeout(timer.current)
    }
  }, [store.data, hydrated])

  useEffect(() => {
    const flush = () => {
      const data = latest.current.data
      if (data === lastSaved.current) return
      // Synchronous journal first (BUG-18): async saves may not run during unload.
      try {
        window.localStorage.setItem(PHARMACY_DRAFT_STAGING_KEY, JSON.stringify(data))
      } catch {
        // Quota/full: fall through to the best-effort async save below.
      }
      savePharmacyState(data, () => {})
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
  return <PharmacyContext.Provider value={value}>{children}</PharmacyContext.Provider>
}

export const usePharmacy = () => useContext(PharmacyContext)
