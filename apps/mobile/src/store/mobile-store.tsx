import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, type Dispatch, type ReactNode } from 'react'
import {
  CLINIC_STATE_COLLECTIONS,
  createEmptyClinicState,
  createRunSync,
  parseClinicState,
  reducer as clinicReducer,
  initialSession,
  type Action,
  type ClinicState,
  type PersistencePort,
  type ReducerPorts,
  type ReachabilityPort,
  type Store,
  type SyncAdapter,
  type SyncConfig,
  type SyncMeta,
  type SyncTransport,
  type TokenStorePort,
} from '@groundwork/clinic-core'
import { registerDeviceWithAdminToken, type MobileSyncConfig } from '../platform/transport'

/**
 * Mobile clinic store (Phase 2): the core clinic reducer (ADR-0043) driven
 * by a provider that owns session/sync effects — the same split as web.
 * The provider hydrates from the document store, pulls (engine
 * dirty=false) on demand when a sync connection exists, and exposes the
 * reducer's dispatch: onboarding (ADR-0046) is the first local mutation
 * (`clinicUpdate` naming the clinic); other screens stay read-only until
 * Phase 3.
 */

const CONFIG_KEY = 'vetcare:mobile:sync:config:v1'
const TOKEN_KEY = 'vetcare:mobile:sync:token:v1'
const META_KEY = 'vetcare:mobile:sync:meta:v1'

const clinicSyncAdapter: SyncAdapter<ClinicState> = {
  describe: (document) => ({
    id: document.clinic.id,
    name: document.clinic.name,
    payload: document,
    empty: CLINIC_STATE_COLLECTIONS.every((key) => document[key].length === 0),
  }),
  read: parseClinicState,
}

/** Trades the administrator token for this device's own token (once, at
 * enrollment). Injected so tests substitute a fake at the network edge
 * instead of mocking fetch; the device composition uses the fetch adapter. */
export type RegisterDevicePort = (
  admin: MobileSyncConfig & { token: string },
  clinicId: string,
  deviceId: string,
  deviceName: string,
) => Promise<{ ok: true; token: string; deviceId: string } | { ok: false; message: string }>

export interface MobileStoreDeps {
  persistence: PersistencePort<ClinicState>
  transport: SyncTransport
  tokenStore: TokenStorePort
  reducerPorts: ReducerPorts
  reachability: ReachabilityPort
  registerDevice?: RegisterDevicePort
}

export interface EnrollInput {
  url: string
  adminToken: string
  deviceName: string
}

export type EnrollResult = { ok: true } | { ok: false; message: string }

export interface MobileStoreValue {
  store: Store
  dispatch: Dispatch<Action>
  hydrated: boolean
  enrolled: boolean
  config: MobileSyncConfig | null
  deviceId: string | null
  /** Device-local keystore access for settings-scale concerns (locale). */
  tokenStore: TokenStorePort
  syncNow: () => Promise<void>
  enroll: (input: EnrollInput) => Promise<EnrollResult>
  turnOffSync: () => Promise<void>
}

const MobileStoreContext = createContext<MobileStoreValue | null>(null)

export const useMobileStore = (): MobileStoreValue => {
  const value = useContext(MobileStoreContext)
  if (!value) throw new Error('useMobileStore must be used inside <MobileStoreProvider>')
  return value
}

export const MobileStoreProvider = ({ deps, children }: { deps: MobileStoreDeps; children: ReactNode }) => {
  const runSync = useMemo(() => createRunSync(deps.transport), [deps.transport])
  const [store, dispatch] = useReducer(
    (state: Store, action: Parameters<typeof clinicReducer>[1]): Store => clinicReducer(state, action, deps.reducerPorts),
    undefined,
    (): Store => ({ data: createEmptyClinicState(deps.reducerPorts.id.newId), session: initialSession }),
  )
  const [hydrated, setHydrated] = useState(false)
  const [config, setConfig] = useState<MobileSyncConfig | null>(null)
  const [deviceId, setDeviceId] = useState<string | null>(null)
  const metaRef = useRef<SyncMeta | null>(null)
  const configRef = useRef<(MobileSyncConfig & { token: string }) | null>(null)
  const latest = useRef(store)
  useEffect(() => {
    latest.current = store
  })

  const syncNowRef = useRef<() => Promise<void>>(async () => undefined)
  const saveMeta = useCallback(
    async (meta: SyncMeta): Promise<void> => {
      metaRef.current = meta
      await deps.tokenStore.setToken(META_KEY, JSON.stringify(meta))
    },
    [deps.tokenStore],
  )

  // Boot: document + device bookkeeping (config/token/meta) from the stores.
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

      const data = loadedData ?? createEmptyClinicState(deps.reducerPorts.id.newId)
      if (!alive) return
      dispatch({
        type: 'hydrate',
        data,
        syncConfig: savedConfig
          ? { url: savedConfig.url, deviceName: savedConfig.deviceName, token: savedConfig.token, clinicId: savedConfig.clinicId }
          : null,
        unsynced: meta.dirty,
        deviceId: meta.deviceId,
      })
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

  // Persist every adopted/committed document (onboarding's clinicUpdate
  // included); Phase 3 adds the web-style debounce here.
  useEffect(() => {
    if (hydrated) void deps.persistence.save(store.data)
  }, [deps.persistence, hydrated, store.data])

  const syncNow = useCallback(async (): Promise<void> => {
    const loaded = configRef.current
    const meta = metaRef.current
    if (!loaded || !meta) return
    const syncConfig: SyncConfig = { url: loaded.url, deviceName: loaded.deviceName, token: loaded.token, clinicId: loaded.clinicId }
    const sent = latest.current.data
    dispatch({ type: 'session', patch: { syncStatus: 'syncing', syncConfig } })
    const result = await runSync({
      config: syncConfig,
      meta,
      document: sent,
      dirty: false,
      online: deps.reachability.isOnline(),
      adapter: clinicSyncAdapter,
    })
    await saveMeta(result.meta)
    dispatch({ type: 'syncSettled', outcome: result.outcome, sent })
  }, [deps.reachability, runSync, saveMeta])

  useEffect(() => {
    syncNowRef.current = syncNow
  })

  const enroll = useCallback(
    async (input: EnrollInput): Promise<EnrollResult> => {
      const meta = metaRef.current ?? { deviceId: deps.reducerPorts.id.newId(), serverVersion: 0, dirty: false }
      const registerDevice = deps.registerDevice ?? registerDeviceWithAdminToken
      const result = await registerDevice(
        { url: input.url, deviceName: input.deviceName, token: input.adminToken },
        latest.current.data.clinic.id,
        meta.deviceId,
        input.deviceName,
      )
      if (!result.ok) return result
      // Write-then-forget (ADR-0042): the admin token is never stored; the
      // device token replaces it from this moment on.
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

  /** Turn sync off (Settings): clears the stored configuration and the
   * device token, and stops the sync status — local records stay put. */
  const turnOffSync = useCallback(async (): Promise<void> => {
    configRef.current = null
    setConfig(null)
    await deps.tokenStore.deleteToken(CONFIG_KEY)
    await deps.tokenStore.deleteToken(TOKEN_KEY)
    dispatch({ type: 'syncDisable' })
  }, [deps.tokenStore])

  const value = useMemo<MobileStoreValue>(
    () => ({ store, dispatch, hydrated, enrolled: config !== null, config, deviceId, tokenStore: deps.tokenStore, syncNow, enroll, turnOffSync }),
    [store, dispatch, hydrated, config, deviceId, deps.tokenStore, syncNow, enroll, turnOffSync],
  )

  return <MobileStoreContext.Provider value={value}>{children}</MobileStoreContext.Provider>
}
