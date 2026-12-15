import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react'
import { AppState } from 'react-native'
import { createEmptyPharmacyState } from '@clinic-core/domain/pharmacy-document'
import { parsePharmacyState } from '@clinic-core/validation/parse'
import { initialPharmacySession, pharmacyReducer, type PharmacyAction, type PharmacyStore } from '@clinic-core/reducers/pharmacy-reducer'
import { runSync } from '@clinic-core/sync/engine'
import type { SyncMeta } from '@clinic-core/sync/transport'
import { loadDocument, saveDocument } from '../platform/sqlite'
import { loadPharmacySyncConfig, loadPharmacySyncMeta, savePharmacySyncMeta } from '../platform/secure-store'
import { transport } from '../platform/transport'
import { currentOnline } from '../platform/network'
import { pharmacySyncAdapter } from './pharmacy-adapter'

/**
 * Mobile pharmacy store: the core pharmacy reducer over the pharmacy
 * document (own SQLite row, own SecureStore bookkeeping, own sync tenant).
 * The reducer's sync-authority gate refuses stock/money finalizing while
 * unsynced — drafts (held bills) stay available offline, as on desktop.
 */

const SAVE_DEBOUNCE_MS = 400

export interface PharmacyMobileContextValue extends PharmacyStore {
  hydrated: boolean
  enrolled: boolean
  dispatch: (action: PharmacyAction) => void
  syncNow: () => void
}

const PharmacyContext = createContext<PharmacyMobileContextValue>({
  data: createEmptyPharmacyState(),
  session: initialPharmacySession,
  hydrated: false,
  enrolled: false,
  dispatch: () => {},
  syncNow: () => {},
})

export const usePharmacyMobileStore = (): PharmacyMobileContextValue => useContext(PharmacyContext)

export const PharmacyMobileProvider = ({ children }: { children: ReactNode }) => {
  const [store, dispatch] = useReducer(pharmacyReducer, { data: createEmptyPharmacyState(), session: initialPharmacySession })
  const [hydrated, setHydrated] = useState(false)
  const latest = useRef(store)
  const metaRef = useRef<SyncMeta | null>(null)
  const runningRef = useRef(false)
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    latest.current = store
  })

  useEffect(() => {
    let alive = true
    void (async () => {
      const [config, meta] = await Promise.all([loadPharmacySyncConfig(), loadPharmacySyncMeta()])
      metaRef.current = meta
      const parsed = parsePharmacyState(loadDocument('pharmacy_state'))
      if (!alive) return
      dispatch({ type: 'hydrate', data: parsed ?? createEmptyPharmacyState(), syncConfig: config, unsynced: meta.dirty, deviceId: meta.deviceId })
      setHydrated(true)
      if (config) dispatch({ type: 'syncRequest' })
    })()
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    if (!hydrated) return
    if (saveTimer.current) clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(() => {
      saveDocument('pharmacy_state', store.data)
      const current = latest.current
      if (metaRef.current) {
        metaRef.current = { ...metaRef.current, dirty: current.session.syncDirty }
        void savePharmacySyncMeta(metaRef.current)
      }
      if (current.session.syncConfig) dispatch({ type: 'syncRequest' })
    }, SAVE_DEBOUNCE_MS)
    return () => {
      if (saveTimer.current) clearTimeout(saveTimer.current)
    }
  }, [store.data, hydrated])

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
        adapter: pharmacySyncAdapter,
      })
      metaRef.current = result.meta
      await savePharmacySyncMeta(result.meta)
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

  const value = useMemo<PharmacyMobileContextValue>(
    () => ({ ...store, hydrated, enrolled: Boolean(store.session.syncConfig), dispatch, syncNow }),
    [store, hydrated, syncNow],
  )

  return <PharmacyContext.Provider value={value}>{children}</PharmacyContext.Provider>
}
