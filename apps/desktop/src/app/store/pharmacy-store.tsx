import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react'
import { initialPharmacyDocument, loadPharmacyState, parsePharmacyState, savePharmacyState } from '@/shared/api/pharmacy-persistence'
import { loadSyncConfig, loadSyncMeta, pharmacySyncKeys, saveSyncConfig, saveSyncMeta, type SyncMeta } from '@/shared/api/sync'
import { parseClinicState } from '@/shared/api/persistence'
import { PHARMACY_STATE_COLLECTIONS, type PharmacyState } from '@/shared/domain/pharmacy-document'
import type { ClinicState } from '@/shared/domain/types'
import { runSync, type SyncAdapter } from './sync'
import { initialPharmacySession, pharmacyReducer, type PharmacyAction, type PharmacyStore } from './pharmacy-reducer'

export { initialPharmacySession, pharmacyReducer, type PharmacyAction, type PharmacyStore, type StockAdjustmentKind } from './pharmacy-reducer'

const now = () => new Date().toISOString()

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

const PHARMACY_DRAFT_STAGING_KEY = 'vetcare-pharmacy-draft-staging'

const SYNC_POLL_MS = 60_000

export const PharmacyProvider = ({ children }: { children: ReactNode }) => {
  const [store, dispatch] = useReducer((state, action) => pharmacyReducer(state, action), { data: initialPharmacyDocument(), session: initialPharmacySession })
  const { session } = store
  const [hydrated, setHydrated] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const latestStore = useRef<PharmacyStore>(store)
  useEffect(() => {
    latestStore.current = store
  })
  const trackedDispatch = useCallback((action: PharmacyAction) => {
    latestStore.current = pharmacyReducer(latestStore.current, action)
    dispatch(action)
  }, [])
  const lastSaved = useRef<PharmacyState | null>(null)
  const syncConnectionKey = useRef<string | null>(null)
  const syncMeta = useRef<SyncMeta | null>(null)
  const syncRunning = useRef(false)

  useEffect(() => {
    let alive = true
    void loadPharmacyState().then((state) => {
      if (!alive) return
      const meta = loadSyncMeta(pharmacySyncKeys)
      syncMeta.current = meta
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
      dispatch({ type: 'hydrate', data: staged ?? state ?? initialPharmacyDocument(), syncConfig: loadSyncConfig(pharmacySyncKeys), unsynced: meta.dirty || staged !== null, deviceId: meta.deviceId })
      setHydrated(true)
    })
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    if (!hydrated) return
    saveSyncConfig(session.syncConfig ?? null, pharmacySyncKeys)
  }, [session.syncConfig, hydrated])

  useEffect(() => {
    if (!hydrated) return
    const config = store.session.syncConfig
    if (!config) return
    const identity = `${config.url}\n${config.clinicId ?? ''}`
    if (syncConnectionKey.current !== null && identity !== syncConnectionKey.current && syncMeta.current) {
      syncMeta.current = { ...syncMeta.current, serverVersion: 0, dirty: true }
      saveSyncMeta(syncMeta.current, pharmacySyncKeys)
    }
    syncConnectionKey.current = identity
  }, [store.session.syncConfig, hydrated])

  useEffect(() => {
    if (!hydrated) return
    if (timer.current) clearTimeout(timer.current)
    if (latestStore.current.session.syncDirty && syncMeta.current && !syncMeta.current.dirty) {
      syncMeta.current = { ...syncMeta.current, dirty: true }
      saveSyncMeta(syncMeta.current, pharmacySyncKeys)
    }
    dispatch({ type: 'session', patch: { saveStatus: 'saving' } })
    timer.current = setTimeout(() => {
      timer.current = null
      savePharmacyState(store.data, (error) => {
        if (error) {
          dispatch({ type: 'session', patch: { saveStatus: 'failed', saveError: error } })
          return
        }
        lastSaved.current = store.data
        dispatch({ type: 'session', patch: { saveStatus: 'saved', savedAt: now(), saveError: undefined } })
        if (latestStore.current.session.syncConfig && (latestStore.current.session.syncDirty || syncMeta.current?.dirty)) dispatch({ type: 'syncRequest' })
      })
    }, SAVE_DEBOUNCE_MS)
    return () => {
      if (timer.current) clearTimeout(timer.current)
    }
  }, [store.data, hydrated])

  useEffect(() => {
    if (!hydrated || !session.syncConfig || session.syncStatus !== 'pending' || syncRunning.current) return
    const config = session.syncConfig
    const meta = syncMeta.current
    if (!meta) return
    const sent = latestStore.current.data
    const dirty = latestStore.current.session.syncDirty || meta.dirty
    syncRunning.current = true
    dispatch({ type: 'session', patch: { syncStatus: 'syncing' } })
    void runSync({ config, meta, document: sent, dirty, online: navigator.onLine, resolution: session.syncResolution, adapter: pharmacySyncAdapter }).then((result) => {
      syncRunning.current = false
      const editedSince = latestStore.current.data !== sent
      if (result.outcome.type === 'pulled' && editedSince) {
        dispatch({ type: 'syncSettled', outcome: result.outcome, sent })
        return
      }
      const stillDirty = result.meta.dirty || (editedSince && latestStore.current.session.syncDirty)
      syncMeta.current = stillDirty ? { ...result.meta, dirty: true } : result.meta
      saveSyncMeta(syncMeta.current, pharmacySyncKeys)
      dispatch({ type: 'syncSettled', outcome: result.outcome, sent })
    })
  }, [hydrated, session.syncConfig, session.syncStatus, session.syncResolution])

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
      const data = latestStore.current.data
      if (data === lastSaved.current) return
      try {
        window.localStorage.setItem(PHARMACY_DRAFT_STAGING_KEY, JSON.stringify(data))
      } catch {}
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
