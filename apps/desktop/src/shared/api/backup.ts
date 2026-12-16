import {
  BackupError,
  inspectBackupContainer,
  packBackupContainer,
  unpackBackupContainer,
} from '@groundwork/clinic-core/backup'
import type { BackupManifest } from '@groundwork/clinic-core/backup'
import { fingerprintPort } from '@/shared/lib/hash'
import { isTauriRuntime } from '@/shared/lib/platform'
import { parseClinicState } from './persistence'
import { loadPharmacyState, parsePharmacyState } from './pharmacy-persistence'
import { loadPhotoBlob, putPhotoBytes } from './photos'
import { invokeTauri } from './tauri'
import tauriConf from '../../../src-tauri/tauri.conf.json'
import type { PharmacyState } from '@/shared/domain/pharmacy-document'
import type { ClinicState } from '@/shared/domain/types'

export type { BackupManifest } from '@groundwork/clinic-core/backup'

/**
 * Backup seam (docs/BACKEND.md B1.1): one file holding the clinic document,
 * the pharmacy document (format v2) and every attachment file, restorable
 * on any device. A v1 clinic-only backup still restores and leaves the
 * pharmacy document untouched. The container itself — pack, manifest,
 * verify-before-replace — lives in `@groundwork/clinic-core/backup` since
 * the Phase 1 extraction; this module is the desktop shim bound to the
 * browser/Tauri adapters: IndexedDB photo bytes, the download/file-picker
 * DOM, and the Rust snapshot commands. UI and store never see a ZIP.
 *
 * The manifest schema is shared with Rust: `BackupManifest` in backup.rs
 * serializes exactly these camelCase fields, and a fixture pins both sides.
 */

/** The release version, read from the one place it is stamped for the
 * desktop build (tauri.conf.json, kept in step with the Cargo workspace);
 * only the browser build compares versions itself (desktop compares in Rust). */
const APP_VERSION = tauriConf.version

export interface RestoreOutcome {
  manifest: BackupManifest
  state: ClinicState
  /** The restored pharmacy document, or null for a v1 clinic-only backup
   * (which leaves the current pharmacy document untouched). */
  pharmacyState?: PharmacyState | null
  /** Whether the backup carried pharmacy records that were restored. */
  hasPharmacyRecords: boolean
  /** Where the previous data was kept, when there was any. */
  rollbackPath?: string
}

export interface SnapshotSummary {
  file: string
  path: string
  manifest: BackupManifest
}

/** Opaque handle on the picked backup File. The UI passes it back
 * without looking inside. */
export type BackupSource = { file: File }

const today = (): string => new Date().toISOString().slice(0, 10)

/** Photo bytes as a typed array. Prefers Blob.arrayBuffer (real browsers,
 * Node) and falls back to FileReader for environments whose Blob lacks it
 * (jsdom). Keeps the adapter usable in every test environment. */
const blobBytes = async (blob: Blob): Promise<Uint8Array> => {
  if (typeof blob.arrayBuffer === 'function') return new Uint8Array(await blob.arrayBuffer())
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.addEventListener('load', () => resolve(new Uint8Array(reader.result as ArrayBuffer)))
    reader.addEventListener('error', () => reject(new BackupError('Could not read the photo bytes.')))
    reader.readAsArrayBuffer(blob)
  })
}

// --- the browser build -------------------------------------------------------

/** Packs the documents and the IndexedDB photo bytes into the same container
 * the desktop writes, then downloads it. The pharmacy document rides along
 * (format v2) when one is passed in; callers that omit it get the persisted
 * pharmacy document loaded, and only a truly absent one (or an explicit
 * null) falls back to the v1 clinic-only container. */
const createBackupWeb = async (state: ClinicState, pharmacy?: PharmacyState | null): Promise<string> => {
  const pharmacyState = pharmacy === undefined ? await loadPharmacyState() : pharmacy
  const packed = await packBackupContainer(fingerprintPort, {
    state,
    pharmacy: pharmacyState,
    appVersion: APP_VERSION,
    includeAttachment: (attachment) => attachment.storage === 'local-idb' || isTauriRuntime(),
    photos: {
      loadPhotoBytes: async (attachment) => {
        const blob = await loadPhotoBlob(attachment)
        return blob ? blobBytes(blob) : null
      },
    },
  })
  const blob = new Blob([packed.archive as BlobPart], { type: 'application/zip' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `vetcare-backup-${today()}.zip`
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 0)
  return anchor.download
}

const pickWebFile = (): Promise<File | null> =>
  new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.zip,application/zip'
    const finish = (file: File | null) => {
      input.remove()
      resolve(file)
    }
    input.addEventListener('change', () => finish(input.files?.[0] ?? null))
    input.addEventListener('cancel', () => finish(null))
    document.body.append(input)
    input.click()
  })

const inspectWeb = async (file: File): Promise<BackupManifest> =>
  inspectBackupContainer(new Uint8Array(await file.arrayBuffer()), APP_VERSION)

const restoreWeb = async (file: File): Promise<RestoreOutcome> => {
  const unpacked = await unpackBackupContainer(
    fingerprintPort,
    new Uint8Array(await file.arrayBuffer()),
    APP_VERSION,
  )
  const verifiedIds = new Set(unpacked.photos.map((photo) => photo.attachment.id))
  const attachments = unpacked.state.attachments.map((attachment) => {
    if (!verifiedIds.has(attachment.id)) return attachment
    // Desktop (Tauri) keeps the restored attachment's storage identity:
    // its bytes went to the file store under the same `<id>.<ext>` key.
    return isTauriRuntime() ? attachment : { ...attachment, storage: 'local-idb' as const, storageKey: undefined }
  })
  const restored: ClinicState = { ...unpacked.state, attachments }
  await Promise.all(
    unpacked.photos.map(async ({ attachment, bytes }) => {
      const stored = await putPhotoBytes(attachment.id, new Blob([bytes as BlobPart], { type: attachment.mime }))
      if (!stored) throw new BackupError(`Could not store ${attachment.caption || 'an attachment'} on this device.`)
    }),
  )
  // Photo bytes from the replaced document are left in place: the browser has
  // no rollback backup (the desktop keeps one), so nothing here is deleted.
  return {
    manifest: unpacked.manifest,
    state: restored,
    pharmacyState: unpacked.pharmacyState,
    hasPharmacyRecords: unpacked.hasPharmacyRecords,
  }
}

// --- the public seam ---------------------------------------------------------

/** Writes a backup of the current documents and downloads it. Pass the live
 * pharmacy document so the backup carries it (v2); omit it to load the
 * persisted one. */
export const createBackup = async (state: ClinicState, pharmacy?: PharmacyState | null): Promise<string | null> =>
  createBackupWeb(state, pharmacy)

/** Asks the clinic for a backup file; null when they cancel. */
export const pickBackup = async (): Promise<BackupSource | null> => {
  const file = await pickWebFile()
  return file ? { file } : null
}

/** Reads the manifest only, so the clinic can see what a restore would bring
 * before anything changes. */
export const readBackupManifest = async (source: BackupSource): Promise<BackupManifest> =>
  inspectWeb(source.file)

/** Restores a backup after all of it has been verified. */
export const restoreBackup = async (source: BackupSource): Promise<RestoreOutcome> =>
  restoreWeb(source.file)

/** Local daily snapshots: the Rust engine keeps them under Tauri (ADR-0036);
 * the browser keeps none, so the list is empty there and the panel hides it. */
export const listSnapshots = async (): Promise<SnapshotSummary[]> => {
  if (!isTauriRuntime()) return []
  try {
    return await invokeTauri<SnapshotSummary[]>('snapshots_list_command')
  } catch {
    return []
  }
}

export const inspectSnapshot = async (snapshot: SnapshotSummary): Promise<BackupManifest> => {
  if (!isTauriRuntime()) throw new BackupError('Snapshots are kept by the desktop app, not the browser.')
  return invokeTauri<BackupManifest>('backup_inspect_command', { path: snapshot.path })
}

export const restoreSnapshot = async (snapshot: SnapshotSummary): Promise<RestoreOutcome> => {
  if (!isTauriRuntime()) throw new BackupError('Snapshots are kept by the desktop app, not the browser.')
  const raw = await invokeTauri<{ manifest: BackupManifest; document: unknown; pharmacyDocument?: unknown; hasPharmacyRecords?: boolean; rollbackPath?: string | null }>('backup_restore_command', { path: snapshot.path })
  const state = parseClinicState(raw.document)
  if (!state) throw new BackupError("The backup's records are not a clinic document.")
  const pharmacyState = raw.pharmacyDocument ? parsePharmacyState(raw.pharmacyDocument) : null
  if (raw.hasPharmacyRecords && !pharmacyState) throw new BackupError("The backup's records are not a pharmacy document.")
  return {
    manifest: raw.manifest,
    state,
    pharmacyState,
    hasPharmacyRecords: raw.hasPharmacyRecords ?? pharmacyState !== null,
    rollbackPath: raw.rollbackPath ?? undefined,
  }
}

export interface DatabaseStatus {
  ok: boolean
  recoveredFrom: string | null
}

/** Local database health: the Rust engine under Tauri (ADR-0036); the
 * browser has no database, so it stays null there and the panel hides it. */
export const databaseStatus = async (): Promise<DatabaseStatus | null> => {
  if (!isTauriRuntime()) return null
  try {
    const raw = await invokeTauri<{ ok?: unknown; recoveredFrom?: unknown }>('database_status_command')
    return { ok: raw.ok === true, recoveredFrom: typeof raw.recoveredFrom === 'string' ? raw.recoveredFrom : null }
  } catch {
    return null
  }
}

/** Attachment files that have disappeared: storage keys from the Rust
 * engine under Tauri; the browser keeps bytes in IndexedDB, so none. */
export const missingAttachmentFiles = async (): Promise<string[]> => {
  if (!isTauriRuntime()) return []
  try {
    return await invokeTauri<string[]>('photos_missing_command')
  } catch {
    return []
  }
}
