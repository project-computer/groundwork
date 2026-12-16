import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, type Dispatch, type ReactNode } from 'react'
import {
  createRunSync,
  initialPharmacySession,
  parseClinicState,
  parsePharmacyState,
  pharmacyReducer,
  PHARMACY_STATE_COLLECTIONS,
  type PersistencePort,
  type PharmacyAction,
  type PharmacySession,
  type PharmacyState,
  type PharmacyStore,
  type ReachabilityPort,
  type ReducerPorts,
  type SyncAdapter,
  type SyncConfig,
  type SyncMeta,
  type SyncResolution,
  type SyncStatus,
  type SyncTransport,
  type TokenStorePort,
} from '@groundwork/clinic-core'
import { registerDeviceWithAdminToken, type MobileSyncConfig } from '../platform/transport'
import { translate } from '../lib/i18n'
import {
  SAVE_DEBOUNCE_MS,
  stableSaveError,
  type AppLifecyclePort,
  type EnrollInput,
  type EnrollResult,
  type RegisterDevicePort,
} from './mobile-store'
import { createSyncCycle, type SyncCycle, type SyncTriggerSources } from './sync-cycle'

/**
 * Mobile pharmacy store (#89, ADR-0042/0046): the shared pharmacy reducer
 * (clinic-core) driven by a provider that owns session/sync effects — the
 * pharmacy twin of mobile-store.tsx, mirroring desktop's separate
 * pharmacy-store. One phone, two documents: its own SQLite table
 * (migration v2), its own SecureStore keys, its own device registration
 * and sync meta, and the same sync engine/cycle as the clinic document
 * (no second sync implementation). The ledger math/FEFO allocation stay
 * in clinic-core; this provider only persists and syncs whole documents.
 */

const CONFIG_KEY = 'vetcare:mobile:pharmacy:sync:config:v1'
const TOKEN_KEY = 'vetcare:mobile:pharmacy:sync:token:v1'
const META_KEY = 'vetcare:mobile:pharmacy:sync:meta:v1'

/**
 * The sync protocol carries clinic-shaped documents, so the pharmacy
 * travels in an envelope (desktop parity): the clinic fields hold the
 * pharmacy's identity with empty clinic collections, and the whole
 * pharmacy document rides in `pharmacy`. The server stores it as its own
 * tenant under the pharmacy id; nothing of the clinic's is inside.
 */
const toEnvelope = (document: PharmacyState) => ({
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
    const parsed = parseClinicState(payload) as (ReturnType<typeof parseClinicState> & { pharmacy?: unknown }) | null
    return parsePharmacyState(parsed?.pharmacy)
  },
}

/** `createEmptyPharmacyState` with the injected id port (Hermes has no
 * global `crypto.randomUUID`; the clinic empty state takes the same seam). */
const emptyPharmacyDocument = (newId: () => string): PharmacyState => ({
  pharmacy: {
    id: newId(),
    name: '',
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    currency: 'THB',
    setupComplete: false,
  },
  customers: [],
  prescriptions: [],
  products: [],
  suppliers: [],
  purchases: [],
  batches: [],
  stockMovements: [],
  dispensings: [],
  sales: [],
  refunds: [],
  audit: [],
})

/**
 * The settle-only-when-synced gate, exposed for the P6 gate issue: with no
 * sync configured the device runs locally (authority held); once the
 * pharmacy is shared, authority requires a `synced` pharmacy session —
 * exactly the reducer's `requireSyncAuthority` rule. UI presents it;
 * the reducer still refuses.
 */
export const hasPharmacySyncAuthority = (session: PharmacySession): boolean =>
  !session.syncConfig || session.syncStatus === 'synced'

const PHARMACY_STATUS_LABEL: Record<SyncStatus, () => string> = {
  disabled: () => translate('Sync is off'),
  pending: () => translate('Waiting to sync'),
  syncing: () => translate('Syncing…'),
  synced: () => translate('Synced'),
  offline: () => translate('Offline — changes stay on this device'),
  failed: () => translate('Sync failed — try again'),
  conflict: () => translate('Sync conflict — review needed'),
  revoked: () => translate('This device was revoked'),
}

export interface PharmacySyncStatusText {
  label: string
  unsynced: boolean
}

/** Translated pharmacy status label (Settings/tab append the translated
 * `unsynced changes` suffix themselves, clinic-row parity). */
export const pharmacySyncStatusText = (enrolled: boolean, status: SyncStatus, dirty: boolean): PharmacySyncStatusText => ({
  label: enrolled ? PHARMACY_STATUS_LABEL[status]() : translate('Not set up yet'),
  unsynced: enrolled && dirty && status !== 'synced',
})

export interface PharmacyStoreDeps {
  persistence: PersistencePort<PharmacyState>
  transport: SyncTransport
  tokenStore: TokenStorePort
  reducerPorts: ReducerPorts
  reachability: ReachabilityPort
  registerDevice?: RegisterDevicePort
  lifecycle?: AppLifecyclePort
  syncTriggers?: SyncTriggerSources
}

export interface PharmacyStoreValue {
  store: PharmacyStore
  dispatch: Dispatch<PharmacyAction>
  hydrated: boolean
  enrolled: boolean
  config: MobileSyncConfig | null
  deviceId: string | null
  /** P6 gate state (see hasPharmacySyncAuthority). */
  hasSyncAuthority: boolean
  syncNow: () => Promise<void>
  resolveSync: (choice: SyncResolution['choice']) => Promise<void>
  retrySync: () => Promise<void>
  enroll: (input: EnrollInput) => Promise<EnrollResult>
  turnOffSync: () => Promise<void>
  retrySave: () => void
}

// Desktop parity (`usePharmacy` never throws): screens rendered without
// the provider (unit renders) degrade to "not set up"; the app root
// always mounts the provider.
const defaultPharmacyValue: PharmacyStoreValue = {
  store: { data: emptyPharmacyDocument(() => 'pharmacy-not-set-up'), session: initialPharmacySession },
  dispatch: () => undefined,
  hydrated: false,
  enrolled: false,
  config: null,
  deviceId: null,
  hasSyncAuthority: true,
  syncNow: async () => undefined,
  resolveSync: async () => undefined,
  retrySync: async () => undefined,
  enroll: async () => ({ ok: false, message: 'Pharmacy sync is not available.' }),
  turnOffSync: async () => undefined,
  retrySave: () => undefined,
}

const PharmacyStoreContext = createContext<PharmacyStoreValue>(defaultPharmacyValue)

export const usePharmacyStore = (): PharmacyStoreValue => useContext(PharmacyStoreContext)

export const PharmacyStoreProvider = ({ deps, children }: { deps: PharmacyStoreDeps; children: ReactNode }) => {
  const runSync = useMemo(() => createRunSync(deps.transport), [deps.transport])
  const [store, dispatch] = useReducer(
    (state: PharmacyStore, action: PharmacyAction): PharmacyStore => pharmacyReducer(state, action, deps.reducerPorts),
    undefined,
    (): PharmacyStore => ({ data: emptyPharmacyDocument(deps.reducerPorts.id.newId), session: initialPharmacySession }),
  )
  const [hydrated, setHydrated] = useState(false)
  const [config, setConfig] = useState<MobileSyncConfig | null>(null)
  const [deviceId, setDeviceId] = useState<string | null>(null)
  const metaRef = useRef<SyncMeta | null>(null)
  const configRef = useRef<(MobileSyncConfig & { token: string }) | null>(null)
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastSaved = useRef<PharmacyState | null>(null)
  const saveSeq = useRef(0)
  const latest = useRef(store)
  useEffect(() => {
    latest.current = store
  })

  const syncNowRef = useRef<() => Promise<void>>(async () => undefined)
  const pendingResolutionRef = useRef<SyncResolution | null>(null)
  const forceNextSyncRef = useRef(false)
  const saveMeta = useCallback(
    async (meta: SyncMeta): Promise<void> => {
      metaRef.current = meta
      await deps.tokenStore.setToken(META_KEY, JSON.stringify(meta))
    },
    [deps.tokenStore],
  )

  // Boot: pharmacy document + its own device bookkeeping (own keys).
  useEffect(() => {
    let alive = true
    void (async () => {
      const [loadedData, rawConfig, token, rawMeta] = await Promise.all([
        deps.persistence.load(),
        deps.tokenStore.getToken(CONFIG_KEY),
        deps.tokenStore.getToken(TOKEN_KEY),
        deps.tokenStore.getToken(META_KEY),
      ])
      let meta: SyncMeta | null = null
      try {
        meta = rawMeta ? (JSON.parse(rawMeta) as SyncMeta) : null
      } catch {
        meta = null
      }
      // Its own device id: the pharmacy tenant registers separately from
      // the clinic tenant on the same phone.
      meta ??= { deviceId: deps.reducerPorts.id.newId(), serverVersion: 0, dirty: false }
      metaRef.current = meta
      setDeviceId(meta.deviceId)

      let savedConfig: (MobileSyncConfig & { token: string }) | null = null
      if (rawConfig && token) {
        try {
          savedConfig = { ...(JSON.parse(rawConfig) as MobileSyncConfig), token }
        } catch {
          savedConfig = null
        }
      }
      configRef.current = savedConfig
      setConfig(savedConfig ? { url: savedConfig.url, deviceName: savedConfig.deviceName, clinicId: savedConfig.clinicId } : null)

      const data = loadedData ?? emptyPharmacyDocument(deps.reducerPorts.id.newId)
      lastSaved.current = data
      if (!alive) return
      const hydrateAction: PharmacyAction = {
        type: 'hydrate',
        data,
        syncConfig: savedConfig
          ? { url: savedConfig.url, deviceName: savedConfig.deviceName, token: savedConfig.token, clinicId: savedConfig.clinicId }
          : null,
        unsynced: meta.dirty,
        deviceId: meta.deviceId,
      }
      // Synchronous ref update (desktop tracked-dispatch parity): the boot
      // pull below reads `latest` before the hydrate render lands, and a
      // stale read would settle as its own stale edit (`pending` forever).
      latest.current = pharmacyReducer(latest.current, hydrateAction, deps.reducerPorts)
      dispatch(hydrateAction)
      setHydrated(true)
      if (savedConfig) {
        // First pull on open is the correctness guarantee (ADR-0044).
        void syncNowRef.current()
      }
    })()
    return () => {
      alive = false
    }
  }, [deps])

  const persistNow = useCallback(
    async (document: PharmacyState): Promise<void> => {
      const seq = ++saveSeq.current
      try {
        await deps.persistence.save(document)
      } catch (error) {
        if (seq === saveSeq.current) {
          dispatch({ type: 'session', patch: { saveStatus: 'failed', saveError: stableSaveError(error) } })
        }
        return
      }
      if (seq !== saveSeq.current) return
      lastSaved.current = document
      if (latest.current.data === document) {
        dispatch({ type: 'session', patch: { saveStatus: 'saved', savedAt: new Date().toISOString(), saveError: undefined } })
      }
    },
    [deps.persistence],
  )

  const flushPendingSave = useCallback((): void => {
    if (saveTimer.current) {
      clearTimeout(saveTimer.current)
      saveTimer.current = null
    }
    const document = latest.current.data
    if (document === lastSaved.current) return
    dispatch({ type: 'session', patch: { saveStatus: 'saving' } })
    void persistNow(document)
  }, [persistNow])

  const retrySave = useCallback((): void => {
    flushPendingSave()
  }, [flushPendingSave])

  // Persist every committed pharmacy change (same debounce/flush rules
  // as the clinic store; a crash reloads the last whole document).
  useEffect(() => {
    if (!hydrated) return
    if (store.data === lastSaved.current) return
    if (latest.current.session.syncDirty && metaRef.current && !metaRef.current.dirty) {
      void saveMeta({ ...metaRef.current, dirty: true })
    }
    dispatch({ type: 'session', patch: { saveStatus: 'saving' } })
    if (saveTimer.current) clearTimeout(saveTimer.current)
    const document = store.data
    saveTimer.current = setTimeout(() => {
      saveTimer.current = null
      void persistNow(document)
    }, SAVE_DEBOUNCE_MS)
    return () => {
      if (saveTimer.current) {
        clearTimeout(saveTimer.current)
        saveTimer.current = null
      }
    }
  }, [hydrated, store.data, persistNow, saveMeta])

  useEffect(() => deps.lifecycle?.onBackground(flushPendingSave), [deps.lifecycle, flushPendingSave])

  const performSync = useCallback(async (): Promise<boolean> => {
    const loaded = configRef.current
    const meta = metaRef.current
    if (!loaded || !meta) return false
    if (latest.current.session.syncStatus === 'revoked') return false
    const resolution = pendingResolutionRef.current ?? latest.current.session.syncResolution
    const forced = forceNextSyncRef.current
    if (latest.current.session.syncStatus === 'conflict' && !resolution && !forced) return false
    forceNextSyncRef.current = false
    const syncConfig: SyncConfig = { url: loaded.url, deviceName: loaded.deviceName, token: loaded.token, clinicId: loaded.clinicId }
    if (!deps.reachability.isOnline()) {
      dispatch({ type: 'session', patch: { syncStatus: 'offline', syncConfig } })
      return false
    }
    const sent = latest.current.data
    dispatch({ type: 'session', patch: { syncStatus: 'syncing', syncConfig } })
    const result = await runSync({
      config: syncConfig,
      meta,
      document: sent,
      dirty: meta.dirty || latest.current.session.syncDirty,
      online: deps.reachability.isOnline(),
      resolution,
      adapter: pharmacySyncAdapter,
    })
    if (resolution && pendingResolutionRef.current === resolution) pendingResolutionRef.current = null
    const editedSince = latest.current.data !== sent
    await saveMeta(editedSince && latest.current.session.syncDirty ? { ...result.meta, dirty: true } : result.meta)
    dispatch({ type: 'syncSettled', outcome: result.outcome, sent })
    return result.outcome.type === 'pulled' || result.outcome.type === 'pushed' || result.outcome.type === 'up-to-date'
  }, [deps.reachability, runSync, saveMeta])

  const syncCycleRef = useRef<SyncCycle | null>(null)

  const syncNow = useCallback(async (): Promise<void> => {
    const cycle = syncCycleRef.current
    if (cycle) await cycle.requestSync()
    else await performSync()
  }, [performSync])

  const resolveSync = useCallback(async (choice: SyncResolution['choice']): Promise<void> => {
    const conflict = latest.current.session.syncConflict
    if (!conflict) return
    pendingResolutionRef.current = { choice, version: conflict.version }
    dispatch({ type: 'syncResolve', choice })
    await syncNowRef.current()
  }, [])

  const retrySync = useCallback(async (): Promise<void> => {
    forceNextSyncRef.current = true
    dispatch({ type: 'syncRequest' })
    await syncNowRef.current()
  }, [])

  useEffect(() => {
    const cycle = createSyncCycle({
      runSync: performSync,
      isOnline: () => deps.reachability.isOnline(),
      isEnabled: () => configRef.current !== null && latest.current.session.syncStatus !== 'revoked',
    })
    syncCycleRef.current = cycle
    const sources = deps.syncTriggers
    const stopForeground = sources?.subscribeForeground((active) => {
      if (active) cycle.notifyForeground()
      else cycle.notifyBackground()
    })
    const stopOnline = sources?.subscribeOnline((nextOnline) => {
      if (nextOnline) {
        cycle.notifyOnline()
      } else {
        cycle.notifyOffline()
        if (configRef.current && latest.current.session.syncStatus !== 'revoked') {
          dispatch({ type: 'session', patch: { syncStatus: 'offline' } })
        }
      }
    })
    return () => {
      stopForeground?.()
      stopOnline?.()
      cycle.dispose()
      if (syncCycleRef.current === cycle) syncCycleRef.current = null
    }
  }, [performSync, deps.reachability, deps.syncTriggers])

  useEffect(() => {
    if (hydrated && config && store.session.syncStatus !== 'revoked') syncCycleRef.current?.refresh()
  }, [hydrated, config, store.session.syncStatus])

  useEffect(() => {
    syncNowRef.current = syncNow
  })

  const enroll = useCallback(
    async (input: EnrollInput): Promise<EnrollResult> => {
      const meta = metaRef.current ?? { deviceId: deps.reducerPorts.id.newId(), serverVersion: 0, dirty: false }
      const registerDevice = deps.registerDevice ?? registerDeviceWithAdminToken
      // Registers as its own device under the pharmacy tenant (the
      // pharmacy id), beside the clinic tenant on the same phone.
      const result = await registerDevice(
        { url: input.url, deviceName: input.deviceName, token: input.adminToken },
        latest.current.data.pharmacy.id,
        meta.deviceId,
        input.deviceName,
      )
      if (!result.ok) return result
      const saved: MobileSyncConfig & { token: string } = {
        url: input.url,
        deviceName: input.deviceName,
        token: result.token,
      }
      configRef.current = saved
      await deps.tokenStore.setToken(CONFIG_KEY, JSON.stringify({ url: saved.url, deviceName: saved.deviceName }))
      await deps.tokenStore.setToken(TOKEN_KEY, result.token)
      await saveMeta(meta)
      setConfig({ url: saved.url, deviceName: saved.deviceName })
      setDeviceId(meta.deviceId)
      dispatch({ type: 'syncConfigure', url: saved.url, deviceName: saved.deviceName, token: result.token })
      await syncNowRef.current()
      return { ok: true }
    },
    [deps.reducerPorts.id, deps.tokenStore, deps.registerDevice, saveMeta],
  )

  const turnOffSync = useCallback(async (): Promise<void> => {
    configRef.current = null
    syncCycleRef.current?.refresh()
    setConfig(null)
    await deps.tokenStore.deleteToken(CONFIG_KEY)
    await deps.tokenStore.deleteToken(TOKEN_KEY)
    dispatch({ type: 'syncDisable' })
  }, [deps.tokenStore])

  const value = useMemo<PharmacyStoreValue>(
    () => ({
      store,
      dispatch,
      hydrated,
      enrolled: config !== null,
      config,
      deviceId,
      hasSyncAuthority: hasPharmacySyncAuthority(store.session),
      syncNow,
      resolveSync,
      retrySync,
      enroll,
      turnOffSync,
      retrySave,
    }),
    [store, dispatch, hydrated, config, deviceId, syncNow, resolveSync, retrySync, enroll, turnOffSync, retrySave],
  )

  return <PharmacyStoreContext.Provider value={value}>{children}</PharmacyStoreContext.Provider>
}
