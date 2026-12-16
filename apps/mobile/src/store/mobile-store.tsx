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

/**
 * Mobile clinic store (Phase 2): the core clinic reducer (ADR-0043) driven
 * by a provider that owns session/sync effects — the same split as web.
 * The provider hydrates from the document store, syncs on open/
 * foreground/reconnect/on demand (pushing when local edits are
 * unacknowledged) and polls every 60 s while active+online
 * (sync-cycle.ts, ADR-0044), and exposes the reducer's dispatch:
 * onboarding (ADR-0046) is the first local mutation
 * (`clinicUpdate` naming the clinic); other screens stay read-only until
 * Phase 3.
 *
 * Persistence mirrors web (reliability scenario R-2): document changes are
 * saved 400 ms after the last change, an app-background transition flushes
 * immediately, and `session.saveStatus` honestly reports saving/saved/
 * failed. A failed save keeps the document in memory; retrying (manual,
 * next edit, or backgrounding) re-attempts the same document. The store
 * never imports React Native/Expo lifecycle APIs: the host injects an
 * `AppLifecyclePort` (platform/app-state.ts on device, a fake in tests).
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

/** Haptic feedback seam (ADR-0041): confirmations and destructive actions. */
export interface HapticsPort {
  confirm: () => void
  destructive: () => void
}

const noopHaptics: HapticsPort = { confirm: () => undefined, destructive: () => undefined }

/** App-background seam: fires when the app leaves the foreground. */
export interface AppLifecyclePort {
  /** Subscribes to background transitions; returns the unsubscribe. */
  onBackground: (handler: () => void) => () => void
}

/** Share-sheet/document-picker seam (ADR-0047); device adapter in platform/backup-files.ts. */
export interface BackupFilePort {
  /** Writes the archive and opens the share sheet; resolves the file name. */
  shareBackupFile: (bytes: Uint8Array, fileName: string) => Promise<string>
  /** Picks a backup file; resolves its bytes, or null when cancelled. */
  pickBackupFile: () => Promise<Uint8Array | null>
  /** Stores one daily Snapshot in the app-files snapshots folder. */
  writeSnapshotFile: (bytes: Uint8Array, fileName: string) => Promise<void>
  /** File names in the snapshots folder. */
  listSnapshotFiles: () => Promise<string[]>
  /** One Snapshot's bytes by file name, or null when gone. */
  readSnapshotFile: (fileName: string) => Promise<Uint8Array | null>
  deleteSnapshotFile: (fileName: string) => Promise<void>
}

/** One daily Snapshot listed in Settings: file name plus its manifest. */
export interface MobileSnapshotSummary {
  file: string
  manifest: BackupManifest
}

/** What a confirmed restore reports back to the clinic. */
export interface MobileRestoreReport {
  manifest: BackupManifest
  /** Carried pharmacy records are not restored: no pharmacy document on mobile yet (Phase 4). */
  hasPharmacyRecords: boolean
}

/** Manifest preview; `confirm` verifies then applies. */
export interface MobileRestorePreview {
  manifest: BackupManifest
  confirm: () => Promise<MobileRestoreReport>
}

// Downscaled by the adapter; nothing written until validation passes.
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

// Denial is a result so the UI can degrade to the other source.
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
  /** Absent picker behaves as cancel. */
  documentPicker?: DocumentPickerPort
  photoStore?: PhotoStorePort
  photoSource?: PhotoSourcePort
  fingerprint?: FingerprintPort
  /** Absent ⇒ silent (tests that never touch haptics). */
  haptics?: HapticsPort
  /** Optional so tests that never background the app need no fake. */
  lifecycle?: AppLifecyclePort
  /** AppState/NetInfo event sources for the sync cycle (ADR-0044);
   * absent in tests that drive `syncNow` directly. */
  syncTriggers?: SyncTriggerSources
  backupFiles?: BackupFilePort
  /** Stamped into/comparing backup manifests (device: app.json version). */
  appVersion?: string
}

/** Debounce window for persisting after the last change (ms) — web parity. */
export const SAVE_DEBOUNCE_MS = 400

/** Stable `session.saveError` code for a full-device save failure (R-10). */
export const SAVE_ERROR_STORAGE_FULL = 'storage.full'

const backupUnavailable = (): Error => new Error('Backup is not available on this device.')

/** Maps a persistence failure to what the session reports: low-storage
 * failures surface the stable `storage.full` code (R-10) instead of a
 * platform message; anything else keeps its message for the indicator. */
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
  /** Device-local keystore access for settings-scale concerns (locale). */
  tokenStore: TokenStorePort
  photoStore?: PhotoStorePort
  photoSource?: PhotoSourcePort
  fingerprint?: FingerprintPort
  /** Id minting through the injected reducer ports (no platform import in UI). */
  newId: () => string
  /** Haptic feedback for confirm/destructive actions (ADR-0041); silent when unprovided. */
  haptics: HapticsPort
  syncNow: () => Promise<void>
  /** Answers the pending sync conflict (keep this device's version, or use
   * the other device's) and runs the cycle that applies the choice. */
  resolveSync: (choice: SyncResolution['choice']) => Promise<void>
  /** Re-runs the cycle against an unresolved conflict to re-fetch the other
   * device's copy (the sheet's "Try again" when it could not be fetched). */
  retrySync: () => Promise<void>
  enroll: (input: EnrollInput) => Promise<EnrollResult>
  turnOffSync: () => Promise<void>
  /** Packs, writes and shares the container; resolves the file name. */
  createBackup: () => Promise<string>
  /** Manifest preview, or null when cancelled; throws BackupError for foreign/newer files. */
  previewRestore: () => Promise<MobileRestorePreview | null>
  /** Daily Snapshots, newest first; empty when snapshots are unavailable. */
  listSnapshots: () => Promise<MobileSnapshotSummary[]>
  /** Manifest preview for one listed Snapshot; confirm verifies then applies. */
  previewSnapshot: (snapshot: MobileSnapshotSummary) => Promise<MobileRestorePreview>
  /** Re-attempts persisting the in-memory document after a failed save. */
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
  // Debounced-save timer and the last document known to be durably saved:
  // the background flush only writes when the live document differs.
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastSaved = useRef<ClinicState | null>(null)
  // Monotonic save sequence: a slow older write finishing after a newer one
  // must not regress `lastSaved` or overwrite the newer write's status.
  const saveSeq = useRef(0)
  // The startup daily-Snapshot attempt: listing waits for it, startup never does.
  const dailySnapshot = useRef<Promise<void> | null>(null)
  const latest = useRef(store)
  useEffect(() => {
    latest.current = store
  })

  const syncNowRef = useRef<() => Promise<void>>(async () => undefined)
  // Synchronous: a cycle started in the same tap reads this, not the unrendered session.
  const pendingResolutionRef = useRef<SyncResolution | null>(null)
  // One forced cycle past the unresolved-conflict guard (retry fetch).
  const forceNextSyncRef = useRef(false)
  const saveMeta = useCallback(
    async (meta: SyncMeta): Promise<void> => {
      metaRef.current = meta
      await deps.tokenStore.setToken(META_KEY, JSON.stringify(meta))
    },
    [deps.tokenStore],
  )

  // No pharmacy document on mobile yet (Phase 4): clinic-only container.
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

  // Once per clinic day; rotation keeps the last seven (Rust parity).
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
        // Never blocks startup: a failed Snapshot is skipped, like desktop.
        dailySnapshot.current = takeDailySnapshot(loadedData).catch(() => undefined)
      }
      if (savedConfig) {
        // First pull on open is the correctness guarantee (ADR-0044).
        void syncNowRef.current()
      }
    })()
    return () => {
      alive = false
    }
  }, [deps, takeDailySnapshot])

  // Writes one document and reports the outcome honestly. A failure keeps
  // the document in memory (nothing is rolled back) and surfaces a stable
  // error; `saved` is only claimed when nothing newer superseded this write.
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
      if (latest.current.data === document) {
        dispatch({ type: 'session', patch: { saveStatus: 'saved', savedAt: new Date().toISOString(), saveError: undefined } })
      }
    },
    [deps.persistence],
  )

  // Cancels any pending debounce and writes the live document now — the
  // background flush (R-2) and the manual retry share this path.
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

  // Persist every committed document change (debounced, web parity). The
  // session is intentionally not a dependency: save-state updates never
  // re-trigger. A process kill inside the window relaunches with the last
  // persisted document — old or new, never a half-written one (single-row
  // upsert, sqlite.ts).
  useEffect(() => {
    if (!hydrated) return
    if (store.data === lastSaved.current) return
    // An edit counts as unsynced from the moment it happens, not from when a
    // sync succeeds: a crash before the next sync still finds it on restart.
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

  // Backgrounding flushes pending saves instead of waiting out the debounce.
  useEffect(() => deps.lifecycle?.onBackground(flushPendingSave), [deps.lifecycle, flushPendingSave])

  // One sync cycle (pushes when local edits are unacknowledged, pulls
  // otherwise). Resolves whether it settled synced, for the cycle's poll
  // backoff. While offline or revoked it settles the banner without
  // touching the network — no sync attempts offline beyond detection.
  const performSync = useCallback(async (): Promise<boolean> => {
    const loaded = configRef.current
    const meta = metaRef.current
    if (!loaded || !meta) return false
    if (latest.current.session.syncStatus === 'revoked') return false
    // Unanswered conflicts block cycles (ADR-0032): only a resolution or explicit retry passes.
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
      // An unsynced local edit is pushed, never pulled over (web parity):
      // the debounce effect marks the meta dirty the moment it happens.
      dirty: meta.dirty || latest.current.session.syncDirty,
      online: deps.reachability.isOnline(),
      resolution,
      adapter: clinicSyncAdapter,
    })
    // Consumed by this cycle; syncSettled clears the session copy.
    if (resolution && pendingResolutionRef.current === resolution) pendingResolutionRef.current = null
    // An edit during the cycle stays dirty across a restart.
    const editedSince = latest.current.data !== sent
    await saveMeta(editedSince && latest.current.session.syncDirty ? { ...result.meta, dirty: true } : result.meta)
    dispatch({ type: 'syncSettled', outcome: result.outcome, sent })
    return result.outcome.type === 'pulled' || result.outcome.type === 'pushed' || result.outcome.type === 'up-to-date'
  }, [deps.reachability, runSync, saveMeta])

  // Sync cycle (R3): foreground/online/pull-to-refresh triggers and the
  // 60 s poll with backoff, coalesced so triggers never overlap a cycle.
  // Created in an effect (it reads the config/latest refs through its
  // callbacks) and disposed with the provider.
  const syncCycleRef = useRef<SyncCycle | null>(null)

  const syncNow = useCallback(async (): Promise<void> => {
    const cycle = syncCycleRef.current
    if (cycle) await cycle.requestSync()
    else await performSync()
  }, [performSync])

  // Record-then-dispatch-then-cycle: the guard reads the ref synchronously.
  const resolveSync = useCallback(
    async (choice: SyncResolution['choice']): Promise<void> => {
      const conflict = latest.current.session.syncConflict
      if (!conflict) return
      pendingResolutionRef.current = { choice, version: conflict.version }
      dispatch({ type: 'syncResolve', choice })
      await syncNowRef.current()
    },
    [],
  )

  // One forced cycle to re-fetch the other copy; still unanswered after.
  const retrySync = useCallback(async (): Promise<void> => {
    forceNextSyncRef.current = true
    dispatch({ type: 'syncRequest' })
    await syncNowRef.current()
  }, [])

  // AppState/NetInfo wiring: foreground and reconnect pull (ADR-0044
  // guarantee), background/offline stop the poll. Going offline settles
  // the banner on `offline` without a network attempt.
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

  // Poll scheduling follows enrollment/hydration and settles (revoked
  // stops it; a successful cycle re-arms the 60 s timer in the cycle).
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
    async (picked: PickedDocument): Promise<MobileImportPreview> => buildImportPreview(picked, latest.current.data, sha256Hex),
    [],
  )

  const createBackup = useCallback(async (): Promise<string> => {
    const backupFiles = deps.backupFiles
    if (!backupFiles) throw backupUnavailable()
    const packed = await packClinicDocument(latest.current.data)
    const fileName = `vetcare-backup-${new Date().toISOString().slice(0, 10)}.zip`
    await backupFiles.shareBackupFile(packed.archive, fileName)
    return fileName
  }, [deps.backupFiles, packClinicDocument])

  // Shared by picked backups and daily Snapshots: inspect, then verify-before-replace on confirm.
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
      } catch {
        // An unreadable Snapshot is skipped, as on desktop.
      }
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
