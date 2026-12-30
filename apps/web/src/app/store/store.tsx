import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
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
import {
  amendVisitOnServer,
  clearOutbox,
  conflictMutations,
  createClinicApi,
  discardRejectedMutations,
  drainClinicOutbox,
  enrolDevice,
  enqueueClinicMutations,
  finalizeVisitOnServer,
  listDevices,
  loadOutbox,
  loadSyncConfig,
  loadSyncMeta,
  pendingMutationCount,
  purgeOutboxForVisit,
  revokeDevice,
  runWithTimeout,
  saveSyncConfig,
  saveSyncMeta,
  syncErrorOutcome,
  type SyncDevice,
  type SyncMeta,
} from '@/shared/api/sync'
import { uploadAttachment } from '@/shared/api/media'
import { applyPullResponse } from '@clinic-core/sync/apply-pull'
import { clinicMutations, isUuid, snapshotMutations } from '@clinic-core/sync/mutations'
import type { SyncOutcome } from '@clinic-core/sync/types'
import { CLINIC_STATE_COLLECTIONS, type ClinicState } from '@/shared/domain/types'
import { sha256Hex } from '@/shared/lib/hash'
import { decodeText } from '@/shared/lib/import/decode'
import { parseSpreadsheet } from '@/shared/lib/import/spreadsheet'
import type { ImportRow, ImportSkipped } from '@/shared/domain/import'
import { initialSession, reducer, type Action, type Store } from './clinic-reducer'

export { initialSession, reducer, type Action, type Store, type View } from './clinic-reducer'

const now = () => new Date().toISOString()
const authorId = (deviceId: string | undefined): string => (deviceId && isUuid(deviceId) ? deviceId : crypto.randomUUID())

/**
 * Domain + orchestration: every mutation flows through the reducer, and the
 * whole document is persisted atomically after each change. The UI never
 * writes state, SQL or files directly — it dispatches, and the store reports
 * save state honestly (draft → saving → saved / failed) so the clinic always
 * knows whether their work is on disk.
 *
 * Sync is row-level and outbox-based (ADR-0051): each committed change is
 * diffed into entity mutations in a durable outbox, drained through
 * `/v1/sync/push`, and the server change-log cursor is pulled through
 * `/v1/sync/pull`. A local save is never shown as "synced" until the server
 * acknowledged every mutation.
 */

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
  // State is committed from a single reducer call rather than useReducer:
  // the reducer generates ids/timestamps, so React must not run it a second
  // time (StrictMode / eager dispatch) or the persisted entity and the staged
  // outbox mutation (or the server copy) would get different ids.
  const [store, setStore] = useState<Store>({ data: initialDocument(), session: initialSession })
  const { session } = store
  const [hydrated, setHydrated] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  // The latest store for callbacks and the page-hide flush (kept out of effect
  // deps; updated synchronously whenever a reducer result is committed).
  const latest = useRef<Store>(store)
  // Internal/store-driven transitions (hydrate, sync pull/apply, session
  // status, attachment state) commit without staging outbox mutations.
  const rawDispatch = useCallback((action: Action) => {
    const before = latest.current
    const after = reducer(before, action)
    if (after === before) return
    latest.current = after
    setStore(after)
  }, [])
  // Eagerly tracked dispatch: the next state is computed synchronously so
  // `latest` is current the instant an action lands - a burst typed and
  // immediately closed is already visible to the page-hide flush (BUG-18),
  // and the outbox receives mutations from the same reducer result that is
  // committed to React state.
  const trackedDispatch = useCallback((action: Action) => {
    const before = latest.current
    const after = reducer(before, action)
    if (after !== before) {
      const rejectedNow = after.session.lastRejection !== undefined && after.session.lastRejection !== before.session.lastRejection
      if (action.type === 'visitDiscard' && after.data !== before.data && !rejectedNow) {
        purgeOutboxForVisit(action.visitId)
      } else if (action.type === 'syncDiscardRejected') {
        discardRejectedMutations()
      } else if (action.type === 'restore') {
        clearOutbox()
        enqueueClinicMutations(snapshotMutations(after.data, { now: Date.now() }))
      } else if (action.type === 'syncConfigure') {
        const previousConfig = before.session.syncConfig
        const nextConfig = after.session.syncConfig
        const connectionChanged =
          nextConfig !== undefined &&
          (previousConfig === undefined || previousConfig.url !== nextConfig.url || previousConfig.clinicId !== nextConfig.clinicId)
        if (connectionChanged) enqueueClinicMutations(snapshotMutations(after.data, { now: Date.now() }))
      } else if (after.data !== before.data) {
        // Pull applications and online lifecycle calls already reflect the
        // server; only local edits are staged.
        const skipStaging =
          action.type === 'syncApplied' ||
          action.type === 'hydrate' ||
          action.type === 'session' ||
          action.type === 'visitFinalized' ||
          action.type === 'visitAmend' ||
          action.type === 'attachmentUploadState'
        if (!skipStaging) enqueueClinicMutations(clinicMutations(before.data, after.data, { now: Date.now() }))
      }
      latest.current = after
      setStore(after)
    }
  }, [])
  // The last document known to be durably saved; the flush journals only
  // when the live document differs from it.
  const lastSaved = useRef<ClinicState | null>(null)
  // Last sync connection identity seen this session, for cursor resets (BUG-12).
  const syncIdentity = useRef<string | null>(null)
  // Device-local sync bookkeeping: this computer's id, the change-log cursor
  // it last pulled through, and whether local work is unacknowledged.
  const syncMeta = useRef<SyncMeta | null>(null)
  // At most one sync cycle runs at a time.
  const syncRunning = useRef(false)
  const uploading = useRef(new Set<string>())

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
      const hasOutbox = pendingMutationCount() > 0 || conflictMutations().length > 0 || loadOutbox().length > 0
      const config = loadSyncConfig()
      rawDispatch({
        type: 'hydrate',
        data: staged ?? state ?? initialDocument(),
        syncConfig: config,
        unsynced: hasOutbox || meta.dirty || staged !== null,
        deviceId: config?.deviceId ?? meta.deviceId,
      })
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
  // persisted cursor for the old one (BUG-12, meta side).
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
    rawDispatch({ type: 'session', patch: { saveStatus: 'saving' } })
    timer.current = setTimeout(() => {
      timer.current = null
      // The effect re-runs on every data change, so this is always the latest document.
      saveState(store.data, (error) => {
        if (error) {
          rawDispatch({ type: 'session', patch: { saveStatus: 'failed', saveError: error } })
          return
        }
        lastSaved.current = store.data
        rawDispatch({ type: 'session', patch: { saveStatus: 'saved', savedAt: now(), saveError: undefined } })
        // Local first: only once the record is safely on disk is the outbox
        // offered to the server. Conflicts need a user decision, not a loop.
        if (latest.current.session.syncConfig && pendingMutationCount() > 0) rawDispatch({ type: 'syncRequest' })
      })
    }, SAVE_DEBOUNCE_MS)
    return () => {
      if (timer.current) clearTimeout(timer.current)
    }
  }, [store.data, hydrated])

  // One sync cycle per trigger: drain the outbox (push), then pull the change
  // log from the saved cursor. A newer edit made during the cycle defers the
  // pull so nothing on screen is overwritten; the next pass catches up.
  useEffect(() => {
    if (!hydrated || !session.syncConfig || session.syncStatus !== 'pending' || syncRunning.current) return
    const config = session.syncConfig
    const meta = syncMeta.current
    if (!meta) return
    syncRunning.current = true
    rawDispatch({ type: 'session', patch: { syncStatus: 'syncing' } })
    const client = createClinicApi(config)
    const sentData = latest.current.data
    void (async () => {
      const drain = await drainClinicOutbox(client)
      if (drain.kind !== 'done') {
        syncRunning.current = false
        const outcome: SyncOutcome =
          drain.kind === 'network'
            ? { type: 'network', online: navigator.onLine }
            : drain.kind === 'revoked'
              ? { type: 'revoked' }
              : { type: 'invalid', message: drain.message }
        rawDispatch({ type: 'syncSettled', outcome })
        return
      }
      try {
        const response = await runWithTimeout(() => client.pull(meta.serverVersion))
        if (latest.current.data !== sentData) {
          syncRunning.current = false
          rawDispatch({ type: 'session', patch: { syncStatus: 'pending' } })
          return
        }
        const merged = applyPullResponse(latest.current.data, response)
        const conflicts = conflictMutations()
        const pending = pendingMutationCount()
        syncMeta.current = { ...meta, serverVersion: response.cursor, dirty: pending > 0 || conflicts.length > 0 }
        saveSyncMeta(syncMeta.current)
        syncRunning.current = false
        rawDispatch({ type: 'syncApplied', data: merged, cursor: response.cursor, rejected: conflicts })
        if (pending > 0) queueMicrotask(() => rawDispatch({ type: 'syncRequest' }))
      } catch (error) {
        syncRunning.current = false
        rawDispatch({ type: 'syncSettled', outcome: syncErrorOutcome(error, navigator.onLine) })
      }
    })()
  }, [hydrated, session.syncConfig, session.syncStatus])

  // Other devices change the clinic while this one sits open: catch up when
  // the network returns, when the page becomes visible, and periodically.
  useEffect(() => {
    const refresh = () => rawDispatch({ type: 'syncRequest' })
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

  // Attachments: upload newly added local files through presign -> PUT ->
  // confirm when clinic sync is configured. A failed file stays marked and is
  // retried after the next successful sync pass (or manual Sync now).
  useEffect(() => {
    if (!hydrated || !session.syncConfig) return
    // Attachments created before sync was configured have no uploadStatus yet:
    // queue them for upload once.
    const unmarked = store.data.attachments.filter((attachment) => attachment.storage !== 'cloud' && attachment.uploadStatus === undefined)
    if (unmarked.length > 0) {
      for (const attachment of unmarked) rawDispatch({ type: 'attachmentUploadState', id: attachment.id, uploadStatus: 'pending' })
      return
    }
    const pending = store.data.attachments.filter((attachment) => attachment.uploadStatus === 'pending')
    for (const attachment of pending) {
      if (uploading.current.has(attachment.id)) continue
      uploading.current.add(attachment.id)
      void uploadAttachment(attachment).then((result) => {
        uploading.current.delete(attachment.id)
        rawDispatch({
          type: 'attachmentUploadState',
          id: attachment.id,
          uploadStatus: result.ok ? 'uploaded' : 'failed',
          ...(result.ok && result.bytes !== undefined ? { bytes: result.bytes } : {}),
        })
      })
    }
  }, [hydrated, session.syncConfig, store.data.attachments])

  // A successful sync pass is a good moment to retry failed uploads.
  useEffect(() => {
    if (!hydrated || !session.syncedAt) return
    for (const attachment of latest.current.data.attachments) {
      if (attachment.uploadStatus === 'failed') rawDispatch({ type: 'attachmentUploadState', id: attachment.id, uploadStatus: 'pending' })
    }
  }, [session.syncedAt, hydrated])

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
 * The devices registered against the same clinic, for the sync panel.
 * `devices` is null until the list arrives — and stays null when the server
 * cannot be reached, so the panel never shows a stale list as current.
 */
export const useSyncDevices = () => {
  const { session } = useClinic()
  const [devices, setDevices] = useState<SyncDevice[] | null>(null)
  const [notice, setNotice] = useState<'revoked' | 'failed' | null>(null)
  const config = session.syncConfig

  useEffect(() => {
    if (!config) return
    let alive = true
    void listDevices(config).then((rows) => {
      if (alive) setDevices(rows)
    })
    return () => {
      alive = false
    }
  }, [config])

  const revoke = async (deviceId: string) => {
    if (!config) return
    const revoked = await revokeDevice(config, deviceId)
    // Refresh the list before announcing success so the row never shows
    // "Allowed" + a revoke button beside the "Device revoked" notice. The
    // revoke already happened, so a failed refresh must not hide the notice.
    if (revoked) {
      try {
        setDevices(await listDevices(config))
      } catch {
        // Keep the current list; the next panel open refreshes it.
      }
    }
    setNotice(revoked ? 'revoked' : 'failed')
  }

  return { devices, notice, revoke }
}

export interface SyncEnrolmentTools {
  busy: boolean
  enrol: (input: { url: string; deviceName: string; enrolmentToken: string }) => Promise<{ ok: boolean; message?: string }>
}

/** Enrols this browser as a device of the clinic (ADR-0049). */
export const useSyncEnrolment = (): SyncEnrolmentTools => {
  const { dispatch } = useClinic()
  const [busy, setBusy] = useState(false)
  const enrol = useCallback(
    async (input: { url: string; deviceName: string; enrolmentToken: string }) => {
      setBusy(true)
      const result = await enrolDevice(input.url, input.deviceName, input.enrolmentToken)
      setBusy(false)
      if (!result.ok) return { ok: false, message: result.message }
      dispatch({
        type: 'syncConfigure',
        url: input.url.trim(),
        deviceName: input.deviceName.trim(),
        token: result.token,
        clinicId: result.clinicId,
        deviceId: result.deviceId,
      })
      return { ok: true }
    },
    [dispatch],
  )
  return { busy, enrol }
}

export interface VisitLifecycleTools {
  /** Finalizes a Draft Visit on the server, then locks it locally. */
  finalize: (visitId: string) => Promise<{ ok: boolean; message?: string }>
  /** Appends an amendment after finalization (online, never edits the visit). */
  amend: (visitId: string, input: { reason: string; content: string }) => Promise<{ ok: boolean; message?: string }>
}

export const useVisitLifecycle = (): VisitLifecycleTools => {
  const { session, dispatch } = useClinic()
  const config = session.syncConfig
  const deviceId = session.syncDeviceId
  return useMemo(
    () => ({
      finalize: async (visitId) => {
        if (!config) return { ok: false, message: 'Connect clinic sync to finalize a visit.' }
        const client = createClinicApi(config)
        const drain = await drainClinicOutbox(client)
        if (drain.kind === 'network') return { ok: false, message: 'The sync server could not be reached. Try again when online.' }
        if (drain.kind === 'revoked') {
          dispatch({ type: 'syncSettled', outcome: { type: 'revoked' } })
          return { ok: false, message: 'This device must be reconnected in Settings before finalizing a visit.' }
        }
        if (drain.kind === 'invalid') return { ok: false, message: drain.message }
        if (drain.rejected > 0) return { ok: false, message: 'Some changes could not be synced. Review them before finalizing.' }
        try {
          const result = await finalizeVisitOnServer(client, visitId, authorId(deviceId))
          dispatch({ type: 'visitFinalized', visitId, finalizedAt: result.finalizedAt })
          return { ok: true }
        } catch (error) {
          const outcome = syncErrorOutcome(error, navigator.onLine)
          if (outcome.type === 'revoked') dispatch({ type: 'syncSettled', outcome })
          return {
            ok: false,
            message:
              outcome.type === 'invalid'
                ? outcome.message
                : outcome.type === 'revoked'
                  ? 'This device must be reconnected in Settings before finalizing a visit.'
                  : 'The sync server could not be reached. Try again when online.',
          }
        }
      },
      amend: async (visitId, input) => {
        if (!config) return { ok: false, message: 'Connect clinic sync to record an amendment.' }
        if (!input.reason.trim() || !input.content.trim()) return { ok: false, message: 'An amendment needs both a reason and the correction.' }
        try {
          const amendment = await amendVisitOnServer(createClinicApi(config), visitId, {
            id: crypto.randomUUID(),
            authorId: authorId(deviceId),
            reason: input.reason,
            content: input.content,
          })
          dispatch({ type: 'visitAmend', amendment })
          return { ok: true }
        } catch (error) {
          const outcome = syncErrorOutcome(error, navigator.onLine)
          if (outcome.type === 'revoked') dispatch({ type: 'syncSettled', outcome })
          return {
            ok: false,
            message:
              outcome.type === 'invalid'
                ? outcome.message
                : outcome.type === 'revoked'
                  ? 'This device must be reconnected in Settings before recording an amendment.'
                  : 'The sync server could not be reached. Try again when online.',
          }
        }
      },
    }),
    [config, deviceId, dispatch],
  )
}

/** What a confirmed restore reports back to the clinic. */
interface RestoreReport {
  manifest: BackupManifest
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
  return useMemo(() => {
    const apply = (outcome: RestoreOutcome): RestoreReport => {
      dispatch({ type: 'restore', data: outcome.state })
      return { manifest: outcome.manifest, rollbackPath: outcome.rollbackPath }
    }
    return {
      backup: () => createBackup(data),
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
  }, [data, dispatch])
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
