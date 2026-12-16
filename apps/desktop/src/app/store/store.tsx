import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react'
import { initialDocument, loadState, parseClinicState, saveState } from '@/shared/api/persistence'
import {
  createBackup,
  databaseStatus,
  inspectSnapshot,
  listSnapshots,
  missingAttachmentFiles,
  pickBackup,
  readBackupManifest,
  restoreBackup,
  restoreSnapshot,
  type BackupManifest,
  type DatabaseStatus,
  type RestoreOutcome,
  type SnapshotSummary,
} from '@/shared/api/backup'
import { listDevices, loadSyncConfig, loadSyncMeta, registerDevice, revokeDevice, saveSyncConfig, saveSyncMeta, type SyncDevice, type SyncMeta } from '@/shared/api/sync'
import { CLINIC_STATE_COLLECTIONS, type ClinicState } from '@/shared/domain/types'
import { sha256Hex } from '@/shared/lib/hash'
import { decodeText } from '@/shared/lib/import/decode'
import { parseSpreadsheet } from '@/shared/lib/import/spreadsheet'
import type { ImportRow, ImportSkipped } from '@/shared/domain/import'
import { runSync, type SyncAdapter } from './sync'
import { initialSession, reducer, type Action, type Store } from './clinic-reducer'
import { usePharmacy } from './pharmacy-store'

export { initialSession, reducer, type Action, type Store, type View } from './clinic-reducer'

const now = () => new Date().toISOString()

/**
 * Domain + orchestration: every mutation flows through the reducer, and the
 * whole document is persisted atomically after each change (SQLite on the
 * desktop, localStorage on the web). The UI never writes state, SQL or files
 * directly — it dispatches, and the store reports save state honestly
 * (draft → saving → saved / failed) so the clinic always knows whether their
 * work is on disk.
 *
 * Sync follows the same rule: when a sync server is configured,
 * each saved change is pushed as one whole document and other devices'
 * changes are pulled into the reducer through `hydrate`-style transitions.
 * The sync status is reported as honestly as the save status — a local save
 * is never shown as "synced".
 */

/** How the clinic document travels through the shared sync protocol. */
export const clinicSyncAdapter: SyncAdapter<ClinicState> = {
  describe: (document) => ({
    id: document.clinic.id,
    name: document.clinic.name,
    payload: document,
    empty: CLINIC_STATE_COLLECTIONS.every((key) => document[key].length === 0),
  }),
  read: parseClinicState,
}

/** The store context: document, session, dispatch, hydration gate. */
interface ClinicContextValue extends Store {
  hydrated: boolean
  dispatch: (action: Action) => void
}

const ClinicContext = createContext<ClinicContextValue>({
  data: initialDocument(),
  session: initialSession,
  hydrated: false,
  dispatch: () => {},
})

/** Debounce window for persisting after the last change (ms). */
const SAVE_DEBOUNCE_MS = 400

/**
 * Synchronous page-hide journal (BUG-18): the pending document is written
 * to localStorage on `pagehide` (atomic, unlike starting an async
 * IndexedDB put during unload) and replayed into the store on boot when
 * the debounced save never landed. Cleared when a save completes.
 */
const DRAFT_STAGING_KEY = 'vetcare-clinic-draft-staging'

/** How often an idle, visible device asks whether another device changed the document. */
const SYNC_POLL_MS = 60_000

export const ClinicProvider = ({ children }: { children: ReactNode }) => {
  const [store, dispatch] = useReducer((state, action) => reducer(state, action), { data: initialDocument(), session: initialSession })
  const { session } = store
  const [hydrated, setHydrated] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  // The latest store for callbacks and the page-hide flush (kept out of effect
  // deps; synced after every render rather than during it).
  const latest = useRef<Store>(store)
  useEffect(() => {
    latest.current = store
  })
  // Eagerly tracked dispatch: the next state is computed synchronously so
  // `latest` is current the instant an action lands — a burst typed and
  // immediately closed is already visible to the page-hide flush (BUG-18),
  // without writing refs during render.
  const trackedDispatch = useCallback((action: Action) => {
    latest.current = reducer(latest.current, action)
    dispatch(action)
  }, [])
  // The last document known to be durably saved; the flush journals only
  // when the live document differs from it.
  const lastSaved = useRef<ClinicState | null>(null)
  // Last sync connection identity seen this session, for BUG-12 meta resets.
  const syncIdentity = useRef<string | null>(null)
  // Device-local sync bookkeeping: this computer's id, the server version it
  // last matched and the change still awaiting the server. It describes the
  // computer, never the clinic, so it stays out of the document.
  const syncMeta = useRef<SyncMeta | null>(null)
  // At most one sync cycle runs at a time; a trigger that lands mid-cycle
  // re-runs when the cycle settles.
  const syncRunning = useRef(false)

  // Restore the persisted document before the first paint of clinic data —
  // the boot screen holds until this resolves (ADR 0012).
  useEffect(() => {
    let alive = true
    void loadState().then((state) => {
      if (!alive) return
      const meta = loadSyncMeta()
      syncMeta.current = meta
      // Replay a page-hide journal whose debounced save never landed (BUG-18).
      let staged: ClinicState | null = null
      try {
        const raw = window.localStorage.getItem(DRAFT_STAGING_KEY)
        if (raw) {
          window.localStorage.removeItem(DRAFT_STAGING_KEY)
          staged = parseClinicState(JSON.parse(raw) as unknown)
        }
      } catch {
        staged = null
      }
      lastSaved.current = state
      // A change that never reached the server before the app closed is still pending.
      dispatch({ type: 'hydrate', data: staged ?? state ?? initialDocument(), syncConfig: loadSyncConfig(), unsynced: meta.dirty || staged !== null, deviceId: meta.deviceId })
      setHydrated(true)
    })
    return () => {
      alive = false
    }
  }, [])

  // The sync connection outlives the app session; it is saved whenever it changes.
  useEffect(() => {
    if (!hydrated) return
    saveSyncConfig(store.session.syncConfig ?? null)
  }, [store.session.syncConfig, hydrated])

  // Re-pointing the connection at a different server/clinic invalidates the
  // persisted bookkeeping for the old one (BUG-12, meta side): forget its
  // version and mark dirty so the local document is pushed to the new server.
  useEffect(() => {
    if (!hydrated) return
    const config = store.session.syncConfig
    if (!config) return
    const identity = `${config.url}\n${config.clinicId ?? ''}`
    if (syncIdentity.current !== null && identity !== syncIdentity.current && syncMeta.current) {
      syncMeta.current = { ...syncMeta.current, serverVersion: 0, dirty: true }
      saveSyncMeta(syncMeta.current)
    }
    syncIdentity.current = identity
  }, [store.session.syncConfig, hydrated])

  // Persist every committed document change (debounced). The session is
  // intentionally not a dependency: save-state updates never re-trigger.
  useEffect(() => {
    if (!hydrated) return
    if (timer.current) clearTimeout(timer.current)
    // An edit counts as unsynced from the moment it happens, not from when a
    // push succeeds: a crash before the next sync still finds it on restart.
    if (latest.current.session.syncDirty && syncMeta.current && !syncMeta.current.dirty) {
      syncMeta.current = { ...syncMeta.current, dirty: true }
      saveSyncMeta(syncMeta.current)
    }
    dispatch({ type: 'session', patch: { saveStatus: 'saving' } })
    timer.current = setTimeout(() => {
      timer.current = null
      // The effect re-runs on every data change, so this is always the latest document.
      saveState(store.data, (error) => {
        if (error) {
          dispatch({ type: 'session', patch: { saveStatus: 'failed', saveError: error } })
          return
        }
        lastSaved.current = store.data
        dispatch({ type: 'session', patch: { saveStatus: 'saved', savedAt: now(), saveError: undefined } })
        // Local first: only once the record is safely on disk is it offered to
        // the server. Sync being off, or nothing being unacknowledged, is a no-op.
        if (latest.current.session.syncConfig && (latest.current.session.syncDirty || syncMeta.current?.dirty)) dispatch({ type: 'syncRequest' })
      })
    }, SAVE_DEBOUNCE_MS)
    return () => {
      if (timer.current) clearTimeout(timer.current)
    }
  }, [store.data, hydrated])

  // One sync cycle per trigger. Pushes when this device has an
  // unacknowledged change, otherwise pulls. The outcome is applied by the
  // reducer; this effect only runs the step and persists the bookkeeping. The
  // status is the trigger: every settled cycle changes it, so "pending" always
  // re-runs, and a request that lands mid-cycle settles with the running one.
  useEffect(() => {
    if (!hydrated || !session.syncConfig || session.syncStatus !== 'pending' || syncRunning.current) return
    const config = session.syncConfig
    const meta = syncMeta.current
    if (!meta) return
    const sent = latest.current.data
    const dirty = latest.current.session.syncDirty || meta.dirty
    syncRunning.current = true
    dispatch({ type: 'session', patch: { syncStatus: 'syncing' } })
    void runSync({ config, meta, document: sent, dirty, online: navigator.onLine, resolution: session.syncResolution, adapter: clinicSyncAdapter }).then((result) => {
      syncRunning.current = false
      // The server's newer copy is never adopted over an edit made while it
      // was being fetched: the bookkeeping stays as it was, so the pending
      // push meets that copy as a visible conflict instead of overwriting it.
      const editedSince = latest.current.data !== sent
      if (result.outcome.type === 'pulled' && editedSince) {
        dispatch({ type: 'syncSettled', outcome: result.outcome, sent })
        return
      }
      // An edit made during the cycle stays unsynced whatever the cycle achieved.
      const stillDirty = result.meta.dirty || (editedSince && latest.current.session.syncDirty)
      syncMeta.current = stillDirty ? { ...result.meta, dirty: true } : result.meta
      saveSyncMeta(syncMeta.current)
      dispatch({ type: 'syncSettled', outcome: result.outcome, sent })
    })
  }, [hydrated, session.syncConfig, session.syncStatus, session.syncResolution])

  // Other devices change the document while this one sits open: catch up when
  // the network returns, when the page becomes visible, and periodically.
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

  // Drafts must be recoverable when the app closes (design-plan §4): a page
  // hide (tab close, window close, navigation) flushes the pending write
  // instead of waiting out the debounce window.
  useEffect(() => {
    const flush = () => {
      const data = latest.current.data
      if (data === lastSaved.current) return
      // Journal synchronously first: an async IndexedDB put started during
      // unload may never run, and saveStatus itself lags a render (BUG-18).
      try {
        window.localStorage.setItem(DRAFT_STAGING_KEY, JSON.stringify(data))
      } catch {
        // Quota/full: fall through to the best-effort async save below.
      }
      saveState(data, () => {})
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
  return <ClinicContext.Provider value={value}>{children}</ClinicContext.Provider>
}

export const useClinic = () => useContext(ClinicContext)

/**
 * The devices registered against the same clinic document, for the sync
 * panel. `devices` is null until the list arrives — and stays null when the
 * server cannot be reached, so the panel never shows a stale list as current.
 */
export const useSyncDevices = () => {
  const { data, session, dispatch } = useClinic()
  const [devices, setDevices] = useState<SyncDevice[] | null>(null)
  const [notice, setNotice] = useState<'revoked' | 'failed' | 'registered' | 'register-failed' | null>(null)
  const [registrationError, setRegistrationError] = useState<string | null>(null)
  const config = session.syncConfig
  const clinicId = data.clinic.id

  useEffect(() => {
    if (!config) return
    let alive = true
    void listDevices(config, clinicId).then((rows) => {
      if (alive) setDevices(rows)
    })
    return () => {
      alive = false
    }
  }, [config, clinicId])

  const revoke = async (deviceId: string) => {
    if (!config) return
    // Revoking blocks a device from the server; its own records stay on it.
    const revoked = await revokeDevice(config, clinicId, deviceId)
    setNotice(revoked ? 'revoked' : 'failed')
    if (revoked) setDevices(await listDevices(config, clinicId))
  }

  /**
   * Trades the administrator token in the connection for this device's own
   * token. The device id is the one stored on this computer, so the token can
   * only ever act as this device.
   */
  const register = async () => {
    if (!config || !session.syncDeviceId) return
    const result = await registerDevice(config, clinicId, session.syncDeviceId, config.deviceName)
    if (!result.ok) {
      setNotice('register-failed')
      setRegistrationError(result.message ?? null)
      return
    }
    setNotice('registered')
    setRegistrationError(null)
    // Saving the connection refreshes the device list and syncs with the new token.
    dispatch({ type: 'syncConfigure', url: config.url, deviceName: config.deviceName, token: result.registration.token, clinicId })
  }

  return { devices, notice, revoke, register, registrationError }
}

/** What a confirmed restore reports back to the clinic. */
interface RestoreReport {
  manifest: BackupManifest
  /** Whether the backup carried pharmacy records that were restored. A
   * clinic-only (v1) backup leaves the current pharmacy document untouched. */
  hasPharmacyRecords: boolean
  /** Where the data that was replaced now lives, when there was any. */
  rollbackPath?: string
}

/** A backup the clinic is about to restore: what it holds, and the action
 * that applies it once they confirm. */
export interface RestorePreview {
  manifest: BackupManifest
  confirm: () => Promise<RestoreReport>
}

export interface DataTools {
  /** Writes a backup; resolves to where it went, or null when cancelled. */
  backup: () => Promise<string | null>
  /** Asks for a backup file and reads its manifest; null when cancelled. */
  previewRestore: () => Promise<RestorePreview | null>
  /** The same preview for one of the local daily snapshots. */
  previewSnapshot: (snapshot: SnapshotSummary) => Promise<RestorePreview>
  snapshots: () => Promise<SnapshotSummary[]>
  /** Local database health and attachment files that have disappeared. */
  status: () => Promise<{ database: DatabaseStatus | null; missingFiles: string[] }>
}

/**
 * Data safety for Settings (docs/BACKEND.md B1): backup, restore and local
 * snapshot access. The UI never touches the backup transport; the restore is
 * dispatched as one reducer action, so the document and its audit event
 * change together.
 */
export const useDataTools = (): DataTools => {
  const { data, dispatch } = useClinic()
  // A backup carries both documents and a restore replaces both, so the
  // tools read the live pharmacy document and only dispatch its restore
  // when the backup carried one — a clinic-only (v1) backup leaves the
  // pharmacy store exactly as it was. The panel renders inside both
  // providers (App.tsx), so both hooks are live there.
  const { data: pharmacyData, dispatch: pharmacyDispatch } = usePharmacy()
  return useMemo(() => {
    const apply = (outcome: RestoreOutcome): RestoreReport => {
      dispatch({ type: 'restore', data: outcome.state })
      if (outcome.hasPharmacyRecords && outcome.pharmacyState) {
        pharmacyDispatch({ type: 'restore', data: outcome.pharmacyState })
      }
      return { manifest: outcome.manifest, hasPharmacyRecords: outcome.hasPharmacyRecords, rollbackPath: outcome.rollbackPath }
    }
    return {
      backup: () => createBackup(data, pharmacyData),
      previewRestore: async () => {
        const source = await pickBackup()
        if (!source) return null
        const manifest = await readBackupManifest(source)
        return { manifest, confirm: async () => apply(await restoreBackup(source)) }
      },
      previewSnapshot: async (snapshot) => {
        const manifest = await inspectSnapshot(snapshot)
        return { manifest, confirm: async () => apply(await restoreSnapshot(snapshot)) }
      },
      snapshots: listSnapshots,
      status: async () => ({ database: await databaseStatus(), missingFiles: await missingAttachmentFiles() }),
    }
  }, [data, dispatch, pharmacyData, pharmacyDispatch])
}

/** A parsed file waiting for the clinic to confirm the import. */
export interface ImportPreview {
  kind: 'csv' | 'document'
  fileName: string
  sourceHash: string
  /** When the same file was imported before (from the audit trail). */
  alreadyImportedAt?: string
  /** CSV: the rows the reducer will import. */
  rows?: ImportRow[]
  /** CSV: rows that cannot be imported, with a reason code. */
  skipped?: ImportSkipped[]
  /** CSV: headers no column matched. */
  unmatchedHeaders?: string[]
  /** VetCare file: the raw document, validated again by the reducer. */
  document?: unknown
  /** VetCare file: record counts per collection, for the preview. */
  counts?: Record<string, number>
}

export interface ImportTools {
  /** Reads and parses a file without changing anything. Throws an Error
   * whose message is a stable code (`import.invalid_json`, …). */
  preview: (file: File) => Promise<ImportPreview>
  /** Applies a reviewed preview as one audited reducer transition. */
  apply: (preview: ImportPreview) => void
}

export const useImportTools = (): ImportTools => {
  const { data, dispatch } = useClinic()
  return useMemo(
    () => ({
      preview: async (file) => {
        const bytes = new Uint8Array(await file.arrayBuffer())
        const sourceHash = await sha256Hex(bytes)
        const alreadyImportedAt = data.audit.find((event) => event.action === 'clinic.import' && event.summary.includes(sourceHash.slice(0, 8)))?.occurredAt
        const text = decodeText(bytes)
        if (text.trimStart().startsWith('{')) {
          let raw: unknown
          try {
            raw = JSON.parse(text)
          } catch {
            throw new Error('import.invalid_json')
          }
          const wrapped = raw as { format?: string; state?: unknown }
          const document = wrapped.format === 'vetcare-export' ? wrapped.state : raw
          const state = parseClinicState(document)
          if (!state) throw new Error('import.invalid_document')
          const counts = Object.fromEntries(CLINIC_STATE_COLLECTIONS.map((key) => [key, state[key].length]))
          return { kind: 'document' as const, fileName: file.name, sourceHash, alreadyImportedAt, document, counts }
        }
        const spreadsheet = parseSpreadsheet(text)
        return { kind: 'csv' as const, fileName: file.name, sourceHash, alreadyImportedAt, rows: spreadsheet.rows, skipped: spreadsheet.skipped, unmatchedHeaders: spreadsheet.unmatched }
      },
      apply: (preview) => {
        if (preview.kind === 'csv' && preview.rows) {
          dispatch({ type: 'importRows', rows: preview.rows, source: preview.fileName, sourceHash: preview.sourceHash })
        } else if (preview.kind === 'document') {
          dispatch({ type: 'importDocument', document: preview.document, source: preview.fileName, sourceHash: preview.sourceHash })
        }
      },
    }),
    [data.audit, dispatch],
  )
}

