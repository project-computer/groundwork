import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react'
import { AppState } from 'react-native'
import {
  CLINIC_STATE_COLLECTIONS,
  createEmptyClinicState,
  type ClinicState,
} from '@clinic-core/domain/types'
import { parseClinicState } from '@clinic-core/validation/parse'
import { initialSession, reducer, type Action, type Store } from '@clinic-core/reducers/clinic-reducer'
import { runSync, type SyncAdapter } from '@clinic-core/sync/engine'
import type { SyncMeta } from '@clinic-core/sync/transport'
import { loadDocument, saveDocument } from '../platform/sqlite'
import { loadLocale, loadSyncConfig, loadSyncMeta, saveLocale, saveSyncMeta } from '../platform/secure-store'
import { transport } from '../platform/transport'
import { currentOnline } from '../platform/network'
import { activateLocale, type Locale } from '../i18n'

/**
 * Mobile store provider: the same reducer + sync engine as desktop, with
 * platform adapters swapped behind the seams — SQLite documents, SecureStore
 * bookkeeping, fetch transport, NetInfo reachability (ADR-0042/0044).
 * Phase 2 is read-only in the UI; writes still flow only through the reducer.
 */

export const clinicSyncAdapter: SyncAdapter<ClinicState> = {
  describe: (document) => ({
    id: document.clinic.id,
    name: document.clinic.name,
    payload: document,
    empty: CLINIC_STATE_COLLECTIONS.every((key) => document[key].length === 0),
  }),
  read: parseClinicState,
}

const SAVE_DEBOUNCE_MS = 400

export interface MobileContextValue extends Store {
  hydrated: boolean
  enrolled: boolean
  dispatch: (action: Action) => void
  syncNow: () => void
  setLocale: (locale: Locale) => void
}

const MobileContext = createContext<MobileContextValue>({
  data: createEmptyClinicState(),
  session: initialSession,
  hydrated: false,
  enrolled: false,
  dispatch: () => {},
  syncNow: () => {},
  setLocale: () => {},
})

export const useMobileStore = (): MobileContextValue => useContext(MobileContext)

const deviceLocale = (): Locale => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale.toLowerCase().startsWith('th') ? 'th' : 'en'
  } catch {
    return 'en'
  }
}

export const MobileProvider = ({ children }: { children: ReactNode }) => {
  const [store, dispatch] = useReducer(reducer, { data: createEmptyClinicState(), session: initialSession })
  const [hydrated, setHydrated] = useState(false)
  const latest = useRef(store)
  const metaRef = useRef<SyncMeta | null>(null)
  const runningRef = useRef(false)
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const hydratedRef = useRef(false)

  useEffect(() => {
    latest.current = store
  })

  useEffect(() => {
    let alive = true
    void (async () => {
      const [config, meta, locale] = await Promise.all([loadSyncConfig(), loadSyncMeta(), loadLocale()])
      metaRef.current = meta
      activateLocale(locale ?? deviceLocale())
      const parsed = parseClinicState(loadDocument('clinic_state'))
      if (!alive) return
      dispatch({ type: 'hydrate', data: parsed ?? createEmptyClinicState(), syncConfig: config, unsynced: meta.dirty, deviceId: meta.deviceId })
      hydratedRef.current = true
      setHydrated(true)
      if (config) dispatch({ type: 'syncRequest' })
    })()
    return () => {
      alive = false
    }
  }, [])

  // Persist after every committed change (debounced), then ask for sync —
  // the same local-first order as desktop: a local save is never "synced"
  // until the server acknowledges it through syncSettled.
  useEffect(() => {
    if (!hydrated) return
    if (saveTimer.current) clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(() => {
      saveDocument('clinic_state', store.data)
      const current = latest.current
      if (metaRef.current) {
        metaRef.current = { ...metaRef.current, dirty: current.session.syncDirty }
        void saveSyncMeta(metaRef.current)
      }
      if (current.session.syncConfig) dispatch({ type: 'syncRequest' })
    }, SAVE_DEBOUNCE_MS)
    return () => {
      if (saveTimer.current) clearTimeout(saveTimer.current)
    }
  }, [store.data, hydrated])

  // One sync cycle at a time; settlement always goes through the reducer so
  // stale-edit protection (compare against `sent`) lives in one place.
  useEffect(() => {
    if (store.session.syncStatus !== 'pending' || runningRef.current) return
    const current = latest.current
    const config = current.session.syncConfig
    const meta = metaRef.current
    if (!config || !meta) return
    runningRef.current = true
    const sent = current.data
    void (async () => {
      const online = await currentOnline()
      const result = await runSync({
        transport,
        config,
        meta,
        document: sent,
        dirty: current.session.syncDirty,
        online,
        resolution: current.session.syncResolution,
        adapter: clinicSyncAdapter,
      })
      metaRef.current = result.meta
      await saveSyncMeta(result.meta)
      runningRef.current = false
      dispatch({ type: 'syncSettled', outcome: result.outcome, sent })
    })()
  }, [store.session.syncStatus])

  const syncNow = useCallback(() => {
    if (latest.current.session.syncConfig) dispatch({ type: 'syncRequest' })
  }, [])

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') syncNow()
    })
    return () => sub.remove()
  }, [syncNow])

  const setLocale = useCallback((locale: Locale) => {
    activateLocale(locale)
    void saveLocale(locale)
  }, [])

  const value = useMemo<MobileContextValue>(
    () => ({
      ...store,
      hydrated,
      enrolled: Boolean(store.session.syncConfig),
      dispatch,
      syncNow,
      setLocale,
    }),
    [store, hydrated, syncNow, setLocale],
  )

  return <MobileContext.Provider value={value}>{children}</MobileContext.Provider>
}
