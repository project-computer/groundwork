import { createContext, useContext, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react'
import { initialPharmacyDocument, loadPharmacyState, parsePharmacyState, savePharmacyState } from '@/shared/api/pharmacy-persistence'
import { loadSyncConfig, loadSyncMeta, pharmacySyncKeys, saveSyncConfig, saveSyncMeta, type SyncMeta } from '@/shared/api/sync'
import { parseClinicState } from '@/shared/api/persistence'
import { PHARMACY_STATE_COLLECTIONS, type PharmacyState } from '@/shared/domain/pharmacy-document'
import type { ClinicState } from '@/shared/domain/types'
import { runSync, type SyncAdapter } from './sync'
import { initialPharmacySession, pharmacyReducer, type PharmacyAction, type PharmacyStore } from './pharmacy-reducer'

export { initialPharmacySession, pharmacyReducer, type PharmacyStore, type StockAdjustmentKind } from './pharmacy-reducer'

const now = () => new Date().toISOString()

/**
 * The pharmacy system's store. It is completely separate from the clinic's:
 * its own document, reducer, persistence and audit trail. The shell renders
 * it as a workspace, but no pharmacy record ever enters the clinic document.
 */

/**
 * The sync protocol carries clinic-shaped documents, so the pharmacy travels
 * in an envelope: the clinic fields hold the pharmacy's identity and empty
 * clinic collections, and the whole pharmacy document rides in `pharmacy`.
 * The server stores it as its own tenant; nothing of the clinic's is inside.
 */
const toEnvelope = (document: PharmacyState): ClinicState & { pharmacy: PharmacyState } => ({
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
    payload: toEnvelope(document),
    empty: PHARMACY_STATE_COLLECTIONS.every((key) => document[key].length === 0),
  }),
  read: (payload) => {
    const parsed = parseClinicState(payload) as (ClinicState & { pharmacy?: unknown }) | null
    return parsePharmacyState(parsed?.pharmacy)
  },
}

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

/** How often an idle, visible device asks whether another device changed the document. */
const SYNC_POLL_MS = 60_000

export const PharmacyProvider = ({ children }: { children: ReactNode }) => {
  const [store, dispatch] = useReducer(pharmacyReducer, { data: initialPharmacyDocument(), session: initialPharmacySession })
  const { session } = store
  const [hydrated, setHydrated] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  // The latest store for callbacks (kept out of effect deps; synced after render).
  const latest = useRef<PharmacyStore>(store)
  useEffect(() => {
    latest.current = store
  })
  // Device-local sync bookkeeping, kept out of the pharmacy document.
  const syncMeta = useRef<SyncMeta | null>(null)
  const syncRunning = useRef(false)

  useEffect(() => {
    let alive = true
    void loadPharmacyState().then((state) => {
      if (!alive) return
      const meta = loadSyncMeta(pharmacySyncKeys)
      syncMeta.current = meta
      dispatch({ type: 'hydrate', data: state ?? initialPharmacyDocument(), syncConfig: loadSyncConfig(pharmacySyncKeys), unsynced: meta.dirty, deviceId: meta.deviceId })
      setHydrated(true)
    })
    return () => {
      alive = false
    }
  }, [])

  // The connection outlives the app session; it is saved whenever it changes.
  useEffect(() => {
    if (!hydrated) return
    saveSyncConfig(session.syncConfig ?? null, pharmacySyncKeys)
  }, [session.syncConfig, hydrated])

  useEffect(() => {
    if (!hydrated) return
    if (timer.current) clearTimeout(timer.current)
    // An edit counts as unsynced from the moment it happens, not from when a
    // push succeeds: a crash before the next sync still finds it on restart.
    if (latest.current.session.syncDirty && syncMeta.current && !syncMeta.current.dirty) {
      syncMeta.current = { ...syncMeta.current, dirty: true }
      saveSyncMeta(syncMeta.current, pharmacySyncKeys)
    }
    dispatch({ type: 'session', patch: { saveStatus: 'saving' } })
    timer.current = setTimeout(() => {
      timer.current = null
      // The effect re-runs on every data change, so this is always the latest document.
      savePharmacyState(store.data, (error) => {
        if (error) {
          dispatch({ type: 'session', patch: { saveStatus: 'failed', saveError: error } })
          return
        }
        dispatch({ type: 'session', patch: { saveStatus: 'saved', savedAt: now(), saveError: undefined } })
        // Local first: only once the record is on disk is it offered to the server.
        if (latest.current.session.syncConfig && (latest.current.session.syncDirty || syncMeta.current?.dirty)) dispatch({ type: 'syncRequest' })
      })
    }, SAVE_DEBOUNCE_MS)
    return () => {
      if (timer.current) clearTimeout(timer.current)
    }
  }, [store.data, hydrated])

  // One sync cycle per trigger. The status is the trigger: every settled
  // cycle changes it, so "pending" always re-runs, and a request that lands
  // mid-cycle settles with the running one.
  useEffect(() => {
    if (!hydrated || !session.syncConfig || session.syncStatus !== 'pending' || syncRunning.current) return
    const config = session.syncConfig
    const meta = syncMeta.current
    if (!meta) return
    const sent = latest.current.data
    const dirty = latest.current.session.syncDirty || meta.dirty
    syncRunning.current = true
    dispatch({ type: 'session', patch: { syncStatus: 'syncing' } })
    void runSync({ config, meta, document: sent, dirty, online: navigator.onLine, resolution: session.syncResolution, adapter: pharmacySyncAdapter }).then((result) => {
      syncRunning.current = false
      // A newer copy is never adopted over an edit made while it was being
      // fetched: the pending push meets that copy as a visible conflict.
      const editedSince = latest.current.data !== sent
      if (result.outcome.type === 'pulled' && editedSince) {
        dispatch({ type: 'syncSettled', outcome: result.outcome, sent })
        return
      }
      const stillDirty = result.meta.dirty || (editedSince && latest.current.session.syncDirty)
      syncMeta.current = stillDirty ? { ...result.meta, dirty: true } : result.meta
      saveSyncMeta(syncMeta.current, pharmacySyncKeys)
      dispatch({ type: 'syncSettled', outcome: result.outcome, sent })
    })
  }, [hydrated, session.syncConfig, session.syncStatus, session.syncResolution])

  // Catch up when the network returns, when the page becomes visible, and periodically.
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

  useEffect(() => {
    const flush = () => {
      if (latest.current.session.saveStatus === 'saving') savePharmacyState(latest.current.data, () => {})
    }
    window.addEventListener('pagehide', flush)
    return () => window.removeEventListener('pagehide', flush)
  }, [])

  const value = useMemo(() => ({ ...store, hydrated, dispatch }), [store, hydrated])
  return <PharmacyContext.Provider value={value}>{children}</PharmacyContext.Provider>
}

export const usePharmacy = () => useContext(PharmacyContext)

