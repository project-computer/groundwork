import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, type Dispatch, type ReactNode } from 'react'
import {
  CLINIC_STATE_COLLECTIONS,
  clinicTodayKey,
  createEmptyClinicState,
  createRunSync,
  inspectBackupContainer,
  packBackupContainer,
  parseClinicState,
  photoKeyCandidates,
  reducer as clinicReducer,
  initialSession,
  unpackBackupContainer,
  type Action,
  type BackupManifest,
  type ClinicState,
  type FingerprintPort,
  type PackedBackup,
  type PersistencePort,
  type PhotoStorePort,
  type ReducerPorts,
  type ReachabilityPort,
  type Store,
  type SyncAdapter,
  type SyncConfig,
  type SyncMeta,
  type SyncResolution,
  type SyncTransport,
  type TokenStorePort,
} from '@groundwork/clinic-core'
import { registerDeviceWithAdminToken, type MobileSyncConfig } from '../platform/transport'
import { createSyncCycle, type SyncCycle, type SyncTriggerSources } from './sync-cycle'
import { sha256Hex } from '../platform/sha256'
import { buildImportPreview, type DocumentPickerPort, type MobileImportPreview, type PickedDocument } from './import-tools'
import { isSnapshotFile, snapshotFileName, snapshotsToPrune } from './snapshots'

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

export type RegisterDevicePort = (
  admin: MobileSyncConfig & { token: string },
  clinicId: string,
  deviceId: string,
  deviceName: string,
) => Promise<{ ok: true; token: string; deviceId: string } | { ok: false; message: string }>

export interface HapticsPort {
  confirm: () => void
  destructive: () => void
}

const noopHaptics: HapticsPort = { confirm: () => undefined, destructive: () => undefined }

export interface AppLifecyclePort {
  onBackground: (handler: () => void) => () => void
}

export interface BackupFilePort {
  shareBackupFile: (bytes: Uint8Array, fileName: string) => Promise<string>
  pickBackupFile: () => Promise<Uint8Array | null>
  writeSnapshotFile: (bytes: Uint8Array, fileName: string) => Promise<void>
  listSnapshotFiles: () => Promise<string[]>
  readSnapshotFile: (fileName: string) => Promise<Uint8Array | null>
  deleteSnapshotFile: (fileName: string) => Promise<void>
}

export interface MobileSnapshotSummary {
  file: string
  manifest: BackupManifest
}

export interface MobileRestoreReport {
  manifest: BackupManifest
  hasPharmacyRecords: boolean
}

export interface MobileRestorePreview {
  manifest: BackupManifest
  confirm: () => Promise<MobileRestoreReport>
}

export interface PhotoCandidate {
  uri: string
  bytes: Uint8Array
  mime: string
  width: number
  height: number
}

export type PhotoSourceResult =
  | { status: 'captured'; candidate: PhotoCandidate }
  | { status: 'cancelled' }
  | { status: 'denied'; source: 'camera' | 'library' }

export interface PhotoSourcePort {
  capturePhoto(): Promise<PhotoSourceResult>
  pickPhoto(): Promise<PhotoSourceResult>
}

export interface MobileStoreDeps {
  persistence: PersistencePort<ClinicState>
  transport: SyncTransport
  tokenStore: TokenStorePort
  reducerPorts: ReducerPorts
  reachability: ReachabilityPort
  registerDevice?: RegisterDevicePort
  documentPicker?: DocumentPickerPort
  photoStore?: PhotoStorePort
  photoSource?: PhotoSourcePort
  fingerprint?: FingerprintPort
  haptics?: HapticsPort
  lifecycle?: AppLifecyclePort
  syncTriggers?: SyncTriggerSources
  backupFiles?: BackupFilePort
  appVersion?: string
}

export const SAVE_DEBOUNCE_MS = 400

export const SAVE_ERROR_STORAGE_FULL = 'storage.full'

const backupUnavailable = (): Error => new Error('Backup is not available on this device.')

export const stableSaveError = (error: unknown): string => {
  const message = error instanceof Error ? error.message : String(error)
  return /(?:ENOSPC|no space|disk full|storage full|quota|SQLITE_FULL)/i.test(message) ? SAVE_ERROR_STORAGE_FULL : message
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
  tokenStore: TokenStorePort
  photoStore?: PhotoStorePort
  photoSource?: PhotoSourcePort
  fingerprint?: FingerprintPort
  newId: () => string
  haptics: HapticsPort
  syncNow: () => Promise<void>
  resolveSync: (choice: SyncResolution['choice']) => Promise<void>
  retrySync: () => Promise<void>
  enroll: (input: EnrollInput) => Promise<EnrollResult>
  turnOffSync: () => Promise<void>
  createBackup: () => Promise<string>
  previewRestore: () => Promise<MobileRestorePreview | null>
  listSnapshots: () => Promise<MobileSnapshotSummary[]>
  previewSnapshot: (snapshot: MobileSnapshotSummary) => Promise<MobileRestorePreview>
  retrySave: () => void
  pickDocument: () => Promise<PickedDocument | null>
  previewImport: (picked: PickedDocument) => Promise<MobileImportPreview>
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
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastSaved = useRef<ClinicState | null>(null)
  const saveSeq = useRef(0)
  const dailySnapshot = useRef<Promise<void> | null>(null)
  const latestStore = useRef(store)
  useEffect(() => {
    latestStore.current = store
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

  const appVersion = deps.appVersion ?? '0.0.0'

  const packClinicDocument = useCallback(
    async (document: ClinicState, createdAt?: string): Promise<PackedBackup> => {
      const photoStore = deps.photoStore
      const fingerprint = deps.fingerprint
      if (!photoStore || !fingerprint) throw backupUnavailable()
      return packBackupContainer(fingerprint, {
        state: document,
        appVersion,
        ...(createdAt ? { createdAt } : {}),
        photos: {
          loadPhotoBytes: async (attachment) => {
            for (const key of photoKeyCandidates(attachment)) {
              // oxlint-disable-next-line no-await-in-loop -- sequential probe: first existing key wins
              const bytes = await photoStore.loadPhoto(key)
              if (bytes) return bytes
            }
            return null
          },
        },
      })
    },
    [deps.photoStore, deps.fingerprint, appVersion],
  )

  const takeDailySnapshot = useCallback(
    async (document: ClinicState): Promise<void> => {
      const backupFiles = deps.backupFiles
      if (!backupFiles || !deps.photoStore || !deps.fingerprint) return
      const at = deps.reducerPorts.clock.now()
      const fileName = snapshotFileName(clinicTodayKey(at))
      if ((await backupFiles.listSnapshotFiles()).includes(fileName)) return
      const packed = await packClinicDocument(document, at.toISOString())
      await backupFiles.writeSnapshotFile(packed.archive, fileName)
      for (const file of snapshotsToPrune(await backupFiles.listSnapshotFiles())) {
        // oxlint-disable-next-line no-await-in-loop -- deletions are cheap and ordered oldest-first
        await backupFiles.deleteSnapshotFile(file)
      }
    },
    [deps.backupFiles, deps.photoStore, deps.fingerprint, deps.reducerPorts.clock, packClinicDocument],
  )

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
      lastSaved.current = data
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
      if (loadedData) {
        dailySnapshot.current = takeDailySnapshot(loadedData).catch(() => undefined)
      }
      if (savedConfig) {
        void syncNowRef.current()
      }
    })()
    return () => {
      alive = false
    }
  }, [deps, takeDailySnapshot])

  const persistNow = useCallback(
    async (document: ClinicState): Promise<void> => {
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
      if (latestStore.current.data === document) {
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
    const document = latestStore.current.data
    if (document === lastSaved.current) return
    dispatch({ type: 'session', patch: { saveStatus: 'saving' } })
    void persistNow(document)
  }, [persistNow])

  const retrySave = useCallback((): void => {
    flushPendingSave()
  }, [flushPendingSave])

  useEffect(() => {
    if (!hydrated) return
    if (store.data === lastSaved.current) return
    if (latestStore.current.session.syncDirty && metaRef.current && !metaRef.current.dirty) {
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
    const loadedConfig = configRef.current
    const meta = metaRef.current
    if (!loadedConfig || !meta) return false
    if (latestStore.current.session.syncStatus === 'revoked') return false
    const resolution = pendingResolutionRef.current ?? latestStore.current.session.syncResolution
    const forced = forceNextSyncRef.current
    if (latestStore.current.session.syncStatus === 'conflict' && !resolution && !forced) return false
    forceNextSyncRef.current = false
    const syncConfig: SyncConfig = { url: loadedConfig.url, deviceName: loadedConfig.deviceName, token: loadedConfig.token, clinicId: loadedConfig.clinicId }
    if (!deps.reachability.isOnline()) {
      dispatch({ type: 'session', patch: { syncStatus: 'offline', syncConfig } })
      return false
    }
    const sent = latestStore.current.data
    dispatch({ type: 'session', patch: { syncStatus: 'syncing', syncConfig } })
    const result = await runSync({
      config: syncConfig,
      meta,
      document: sent,
      dirty: meta.dirty || latestStore.current.session.syncDirty,
      online: deps.reachability.isOnline(),
      resolution,
      adapter: clinicSyncAdapter,
    })
    if (resolution && pendingResolutionRef.current === resolution) pendingResolutionRef.current = null
    const editedSince = latestStore.current.data !== sent
    await saveMeta(editedSince && latestStore.current.session.syncDirty ? { ...result.meta, dirty: true } : result.meta)
    dispatch({ type: 'syncSettled', outcome: result.outcome, sent })
    return result.outcome.type === 'pulled' || result.outcome.type === 'pushed' || result.outcome.type === 'up-to-date'
  }, [deps.reachability, runSync, saveMeta])

  const syncCycleRef = useRef<SyncCycle | null>(null)

  const syncNow = useCallback(async (): Promise<void> => {
    const cycle = syncCycleRef.current
    if (cycle) await cycle.requestSync()
    else await performSync()
  }, [performSync])

  const resolveSync = useCallback(
    async (choice: SyncResolution['choice']): Promise<void> => {
      const conflict = latestStore.current.session.syncConflict
      if (!conflict) return
      pendingResolutionRef.current = { choice, version: conflict.version }
      dispatch({ type: 'syncResolve', choice })
      await syncNowRef.current()
    },
    [],
  )

  const retrySync = useCallback(async (): Promise<void> => {
    forceNextSyncRef.current = true
    dispatch({ type: 'syncRequest' })
    await syncNowRef.current()
  }, [])

  useEffect(() => {
    const cycle = createSyncCycle({
      runSync: performSync,
      isOnline: () => deps.reachability.isOnline(),
      isEnabled: () => configRef.current !== null && latestStore.current.session.syncStatus !== 'revoked',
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
        if (configRef.current && latestStore.current.session.syncStatus !== 'revoked') {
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
      const result = await registerDevice(
        { url: input.url, deviceName: input.deviceName, token: input.adminToken },
        latestStore.current.data.clinic.id,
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

  const pickDocument = useCallback(async (): Promise<PickedDocument | null> => {
    if (!deps.documentPicker) return null
    return deps.documentPicker.pickDocument()
  }, [deps.documentPicker])

  const previewImport = useCallback(
    async (picked: PickedDocument): Promise<MobileImportPreview> => buildImportPreview(picked, latestStore.current.data, sha256Hex),
    [],
  )

  const createBackup = useCallback(async (): Promise<string> => {
    const backupFiles = deps.backupFiles
    if (!backupFiles) throw backupUnavailable()
    const packed = await packClinicDocument(latestStore.current.data)
    const fileName = `vetcare-backup-${new Date().toISOString().slice(0, 10)}.zip`
    await backupFiles.shareBackupFile(packed.archive, fileName)
    return fileName
  }, [deps.backupFiles, packClinicDocument])

  const previewFromArchive = useCallback(
    async (archive: Uint8Array): Promise<MobileRestorePreview> => {
      const manifest = inspectBackupContainer(archive, appVersion)
      return {
        manifest,
        confirm: async () => {
          const photoStore = deps.photoStore
          const fingerprint = deps.fingerprint
          if (!fingerprint) throw backupUnavailable()
          const unpacked = await unpackBackupContainer(fingerprint, archive, appVersion)
          const storedById = new Map<string, { storageKey: string; contentHash: string; size: number }>()
          await Promise.all(
            unpacked.photos.map(async ({ attachment, bytes }) => {
              if (!photoStore) throw backupUnavailable()
              const stored = await photoStore.putPhoto(bytes, attachment.mime)
              storedById.set(attachment.id, stored)
            }),
          )
          const attachments = unpacked.state.attachments.map((attachment) => {
            const stored = storedById.get(attachment.id)
            return stored
              ? { ...attachment, storage: 'local-file' as const, storageKey: stored.storageKey, contentHash: stored.contentHash, bytes: stored.size }
              : attachment
          })
          dispatch({ type: 'restore', data: { ...unpacked.state, attachments } })
          return { manifest: unpacked.manifest, hasPharmacyRecords: unpacked.hasPharmacyRecords }
        },
      }
    },
    [deps.photoStore, deps.fingerprint, appVersion, dispatch],
  )

  const previewRestore = useCallback(async (): Promise<MobileRestorePreview | null> => {
    const backupFiles = deps.backupFiles
    if (!backupFiles) throw backupUnavailable()
    const archive = await backupFiles.pickBackupFile()
    return archive ? previewFromArchive(archive) : null
  }, [deps.backupFiles, previewFromArchive])

  const listSnapshots = useCallback(async (): Promise<MobileSnapshotSummary[]> => {
    const backupFiles = deps.backupFiles
    if (!backupFiles) return []
    await dailySnapshot.current
    const fileNames = (await backupFiles.listSnapshotFiles()).filter(isSnapshotFile).toSorted((a, b) => b.localeCompare(a))
    const archives = await Promise.all(fileNames.map((file) => backupFiles.readSnapshotFile(file)))
    const summaries: MobileSnapshotSummary[] = []
    fileNames.forEach((file, index) => {
      const archive = archives[index]
      if (!archive) return
      try {
        summaries.push({ file, manifest: inspectBackupContainer(archive, appVersion) })
      } catch {}
    })
    return summaries
  }, [deps.backupFiles, appVersion])

  const previewSnapshot = useCallback(
    async (snapshot: MobileSnapshotSummary): Promise<MobileRestorePreview> => {
      const backupFiles = deps.backupFiles
      if (!backupFiles) throw backupUnavailable()
      const archive = await backupFiles.readSnapshotFile(snapshot.file)
      if (!archive) throw new Error('This snapshot could not be read.')
      return previewFromArchive(archive)
    },
    [deps.backupFiles, previewFromArchive],
  )

  const value = useMemo<MobileStoreValue>(
    () => ({
      store,
      dispatch,
      hydrated,
      enrolled: config !== null,
      config,
      deviceId,
      tokenStore: deps.tokenStore,
      photoStore: deps.photoStore,
      photoSource: deps.photoSource,
      fingerprint: deps.fingerprint,
      newId: () => deps.reducerPorts.id.newId(),
      haptics: deps.haptics ?? noopHaptics,
      syncNow,
      resolveSync,
      retrySync,
      enroll,
      turnOffSync,
      createBackup,
      previewRestore,
      listSnapshots,
      previewSnapshot,
      retrySave,
      pickDocument,
      previewImport,
    }),
    [store, dispatch, hydrated, config, deviceId, deps.tokenStore, deps.photoStore, deps.photoSource, deps.fingerprint, deps.reducerPorts, deps.haptics, syncNow, resolveSync, retrySync, enroll, turnOffSync, createBackup, previewRestore, listSnapshots, previewSnapshot, retrySave, pickDocument, previewImport],
  )

  return <MobileStoreContext.Provider value={value}>{children}</MobileStoreContext.Provider>
}
