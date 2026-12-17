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

export const clinicSyncAdapter: SyncAdapter<ClinicState> = {
  describe: (document) => ({
    id: document.clinic.id,
    name: document.clinic.name,
    payload: document,
    empty: CLINIC_STATE_COLLECTIONS.every((key) => document[key].length === 0),
  }),
  read: parseClinicState,
}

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

const SAVE_DEBOUNCE_MS = 400

const DRAFT_STAGING_KEY = 'vetcare-clinic-draft-staging'

const SYNC_POLL_MS = 60_000

const readStagedDraft = (): ClinicState | null => {
  try {
    const raw = window.localStorage.getItem(DRAFT_STAGING_KEY)
    if (!raw) return null
    window.localStorage.removeItem(DRAFT_STAGING_KEY)
    return parseClinicState(JSON.parse(raw) as unknown)
  } catch {
    return null
  }
}

const stageDraft = (data: ClinicState): void => {
  try {
    window.localStorage.setItem(DRAFT_STAGING_KEY, JSON.stringify(data))
  } catch {}
}

export const ClinicProvider = ({ children }: { children: ReactNode }) => {
  const [store, dispatch] = useReducer((state, action) => reducer(state, action), { data: initialDocument(), session: initialSession })
  const { session } = store
  const [hydrated, setHydrated] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const latestStore = useRef<Store>(store)
  useEffect(() => {
    latestStore.current = store
  })
  const trackedDispatch = useCallback((action: Action) => {
    latestStore.current = reducer(latestStore.current, action)
    dispatch(action)
  }, [])
  const lastSaved = useRef<ClinicState | null>(null)
  const syncConnectionKey = useRef<string | null>(null)
  const syncMeta = useRef<SyncMeta | null>(null)
  const syncRunning = useRef(false)

  useEffect(() => {
    let alive = true
    void loadState().then((state) => {
      if (!alive) return
      const meta = loadSyncMeta()
      syncMeta.current = meta
      const staged = readStagedDraft()
      lastSaved.current = state
      dispatch({ type: 'hydrate', data: staged ?? state ?? initialDocument(), syncConfig: loadSyncConfig(), unsynced: meta.dirty || staged !== null, deviceId: meta.deviceId })
      setHydrated(true)
    })
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    if (!hydrated) return
    saveSyncConfig(store.session.syncConfig ?? null)
  }, [store.session.syncConfig, hydrated])

  useEffect(() => {
    if (!hydrated) return
    const config = store.session.syncConfig
    if (!config) return
    const identity = `${config.url}\n${config.clinicId ?? ''}`
    if (syncConnectionKey.current !== null && identity !== syncConnectionKey.current && syncMeta.current) {
      syncMeta.current = { ...syncMeta.current, serverVersion: 0, dirty: true }
      saveSyncMeta(syncMeta.current)
    }
    syncConnectionKey.current = identity
  }, [store.session.syncConfig, hydrated])

  useEffect(() => {
    if (!hydrated) return
    if (timer.current) clearTimeout(timer.current)
    if (latestStore.current.session.syncDirty && syncMeta.current && !syncMeta.current.dirty) {
      syncMeta.current = { ...syncMeta.current, dirty: true }
      saveSyncMeta(syncMeta.current)
    }
    dispatch({ type: 'session', patch: { saveStatus: 'saving' } })
    timer.current = setTimeout(() => {
      timer.current = null
      saveState(store.data, (error) => {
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
    void runSync({ config, meta, document: sent, dirty, online: navigator.onLine, resolution: session.syncResolution, adapter: clinicSyncAdapter }).then((result) => {
      syncRunning.current = false
      const editedSince = latestStore.current.data !== sent
      if (result.outcome.type === 'pulled' && editedSince) {
        dispatch({ type: 'syncSettled', outcome: result.outcome, sent })
        return
      }
      const stillDirty = result.meta.dirty || (editedSince && latestStore.current.session.syncDirty)
      syncMeta.current = stillDirty ? { ...result.meta, dirty: true } : result.meta
      saveSyncMeta(syncMeta.current)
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
      stageDraft(data)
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
    const revoked = await revokeDevice(config, clinicId, deviceId)
    setNotice(revoked ? 'revoked' : 'failed')
    if (revoked) setDevices(await listDevices(config, clinicId))
  }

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
    dispatch({ type: 'syncConfigure', url: config.url, deviceName: config.deviceName, token: result.registration.token, clinicId })
  }

  return { devices, notice, revoke, register, registrationError }
}

interface RestoreReport {
  manifest: BackupManifest
  hasPharmacyRecords: boolean
  rollbackPath?: string
}

export interface RestorePreview {
  manifest: BackupManifest
  confirm: () => Promise<RestoreReport>
}

export interface DataTools {
  backup: () => Promise<string | null>
  previewRestore: () => Promise<RestorePreview | null>
  previewSnapshot: (snapshot: SnapshotSummary) => Promise<RestorePreview>
  snapshots: () => Promise<SnapshotSummary[]>
  status: () => Promise<{ database: DatabaseStatus | null; missingFiles: string[] }>
}

export const useDataTools = (): DataTools => {
  const { data, dispatch } = useClinic()
  const { data: pharmacyData, dispatch: pharmacyDispatch } = usePharmacy()
  return useMemo(() => {
    const applyRestore = (outcome: RestoreOutcome): RestoreReport => {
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
        return { manifest, confirm: async () => applyRestore(await restoreBackup(source)) }
      },
      previewSnapshot: async (snapshot) => {
        const manifest = await inspectSnapshot(snapshot)
        return { manifest, confirm: async () => applyRestore(await restoreSnapshot(snapshot)) }
      },
      snapshots: listSnapshots,
      status: async () => ({ database: await databaseStatus(), missingFiles: await missingAttachmentFiles() }),
    }
  }, [data, dispatch, pharmacyData, pharmacyDispatch])
}

export interface ImportPreview {
  kind: 'csv' | 'document'
  fileName: string
  sourceHash: string
  alreadyImportedAt?: string
  rows?: ImportRow[]
  skipped?: ImportSkipped[]
  unmatchedHeaders?: string[]
  document?: unknown
  counts?: Record<string, number>
}

export interface ImportTools {
  preview: (file: File) => Promise<ImportPreview>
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
          const exportEnvelope = raw as { format?: string; state?: unknown }
          const document = exportEnvelope.format === 'vetcare-export' ? exportEnvelope.state : raw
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
