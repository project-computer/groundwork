import { unzipSync, zipSync } from 'fflate'
import { sha256Hex } from '@/shared/lib/hash'
import { isTauriRuntime } from '@/shared/lib/platform'
import { parseClinicState } from './persistence'
import { loadPharmacyState, parsePharmacyState } from './pharmacy-persistence'
import { loadPhotoBlob, putPhotoBytes } from './photos'
import { invokeTauri } from './tauri'
import type { PharmacyState } from '@/shared/domain/pharmacy-document'
import type { Attachment, ClinicState } from '@/shared/domain/types'

/**
 * Backup seam (docs/BACKEND.md B1.1): one file holding the clinic document,
 * the pharmacy document (format v2) and every attachment file, restorable
 * on any device. A v1 clinic-only backup still restores and leaves the
 * pharmacy document untouched. The browser build
 * packs and unpacks the container in TypeScript with fflate, storing photo
 * bytes in IndexedDB; the native apps pack the same container in Rust
 * (`core/vetcare-storage`). UI and store never see a ZIP.
 *
 * The manifest schema is shared with Rust: `BackupManifest` in backup.rs
 * serializes exactly these camelCase fields, and a fixture pins both sides.
 */

/** Kept in step with the release version (Cargo workspace / tauri.conf);
 * only the browser build compares versions itself (desktop compares in Rust). */
const APP_VERSION = '0.6.4'

const BACKUP_FORMAT = 'vetcare-backup'
/** Current container version: clinic + pharmacy documents. Version 1 was
 * clinic-only and still restores (see restoreWeb). */
const BACKUP_FORMAT_VERSION = 2
const PHARMACY_ENTRY = 'pharmacy.json'

interface BackupEntry {
  /** `photos/<storageKey>` inside the container. */
  name: string
  bytes: number
  sha256: string
}

export interface BackupManifest {
  format: string
  version: number
  createdAt: string
  appVersion: string
  clinic: { id: string; name: string }
  counts: Record<string, number>
  /** The pharmacy identity; absent in v1 (clinic-only) backups. */
  pharmacy?: { id: string; name: string } | null
  /** Pharmacy collection counts; absent in v1 backups. */
  pharmacyCounts?: Record<string, number> | null
  documentSha256: string
  /** Hash of `pharmacy.json`; absent in v1 backups. */
  pharmacySha256?: string | null
  entries: BackupEntry[]
  /** Attachment ids whose bytes were already gone when the backup was made. */
  missing: string[]
}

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

class BackupError extends Error {}

const today = (): string => new Date().toISOString().slice(0, 10)

const extensionFor = (mime: string): string => {
  if (mime === 'image/jpeg') return 'jpg'
  if (mime === 'image/png') return 'png'
  if (mime === 'image/webp') return 'webp'
  if (mime === 'image/gif') return 'gif'
  if (mime === 'application/pdf') return 'pdf'
  return 'bin'
}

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

const countsOf = (state: object): Record<string, number> =>
  Object.fromEntries(Object.entries(state).map(([key, value]) => [key, Array.isArray(value) ? value.length : 1]))

/** The attachment a container entry belongs to: by storage key, else by id. */
const attachmentForEntry = (attachments: Attachment[], name: string): Attachment | undefined => {
  const key = name.replace(/^photos\//, '')
  const stem = key.includes('.') ? key.slice(0, key.lastIndexOf('.')) : key
  return attachments.find((attachment) => attachment.storageKey === key || attachment.id === stem)
}

// --- the browser build -------------------------------------------------------

/** Packs the documents and the IndexedDB photo bytes into the same container
 * the desktop writes, then downloads it. The pharmacy document rides along
 * (format v2) when one is passed in; callers that omit it get the persisted
 * pharmacy document loaded, and only a truly absent one (or an explicit
 * null) falls back to the v1 clinic-only container. */
const createBackupWeb = async (state: ClinicState, pharmacy?: PharmacyState | null): Promise<string> => {
  const pharmacyState = pharmacy === undefined ? await loadPharmacyState() : pharmacy
  const pharmacyBytes = pharmacyState ? new TextEncoder().encode(JSON.stringify(pharmacyState, null, 2)) : undefined
  const documentJson = JSON.stringify(state, null, 2)
  const documentBytes = new TextEncoder().encode(documentJson)
  const files: Record<string, [Uint8Array, { level: 0 }]> = {}
  const entries: BackupEntry[] = []
  const missing: string[] = []
  // Read the photo bytes in parallel; entries keep the document's order.
  const packed = await Promise.all(
    state.attachments
      .filter((attachment) => attachment.storage === 'local-idb' || isTauriRuntime())
      .map(async (attachment) => {
        const blob = await loadPhotoBlob(attachment)
        if (!blob) return { attachment, entry: null }
        const bytes = await blobBytes(blob)
        const name = `photos/${attachment.id}.${extensionFor(attachment.mime)}`
        return { attachment, entry: { name, bytes, sha256: await sha256Hex(bytes) } }
      }),
  )
  for (const { attachment, entry } of packed) {
    if (!entry) {
      missing.push(attachment.id)
      continue
    }
    files[entry.name] = [entry.bytes, { level: 0 }]
    entries.push({ name: entry.name, bytes: entry.bytes.length, sha256: entry.sha256 })
  }
  const manifest: BackupManifest = {
    format: BACKUP_FORMAT,
    version: pharmacyBytes ? BACKUP_FORMAT_VERSION : 1,
    createdAt: new Date().toISOString(),
    appVersion: APP_VERSION,
    clinic: { id: state.clinic.id, name: state.clinic.name },
    counts: countsOf(state),
    ...(pharmacyState && pharmacyBytes
      ? {
          pharmacy: { id: pharmacyState.pharmacy.id, name: pharmacyState.pharmacy.name },
          pharmacyCounts: countsOf(pharmacyState),
          pharmacySha256: await sha256Hex(pharmacyBytes),
        }
      : {}),
    documentSha256: await sha256Hex(documentBytes),
    entries,
    missing,
  }
  const archive = zipSync(
    {
      'manifest.json': [new TextEncoder().encode(JSON.stringify(manifest, null, 2)), { level: 0 }],
      'document.json': [documentBytes, { level: 0 }],
      ...(pharmacyBytes ? { [PHARMACY_ENTRY]: [pharmacyBytes, { level: 0 }] as [Uint8Array, { level: 0 }] } : {}),
      ...files,
    },
    { mtime: new Date() },
  )
  const blob = new Blob([archive as BlobPart], { type: 'application/zip' })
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

const readWebArchive = async (file: File): Promise<{ manifest: BackupManifest; entries: Record<string, Uint8Array> }> => {
  let entries: Record<string, Uint8Array>
  try {
    entries = unzipSync(new Uint8Array(await file.arrayBuffer()))
  } catch {
    throw new BackupError('This file is not a readable backup.')
  }
  const manifestBytes = entries['manifest.json']
  if (!manifestBytes) throw new BackupError('This file is not a VetCare backup.')
  let manifest: BackupManifest
  try {
    manifest = JSON.parse(new TextDecoder().decode(manifestBytes)) as BackupManifest
  } catch {
    throw new BackupError('This file is not a VetCare backup (manifest unreadable).')
  }
  if (manifest.format !== BACKUP_FORMAT) throw new BackupError('This file is not a VetCare backup.')
  if (manifest.version > BACKUP_FORMAT_VERSION) throw new BackupError('This backup comes from a newer VetCare format — update VetCare first.')
  if (manifest.appVersion.localeCompare(APP_VERSION, undefined, { numeric: true }) > 0) {
    throw new BackupError(`This backup was made by VetCare ${manifest.appVersion} — update VetCare first.`)
  }
  return { manifest, entries }
}

const inspectWeb = async (file: File): Promise<BackupManifest> => (await readWebArchive(file)).manifest

const restoreWeb = async (file: File): Promise<RestoreOutcome> => {
  const { manifest, entries } = await readWebArchive(file)
  const documentBytes = entries['document.json']
  if (!documentBytes) throw new BackupError("The backup's records are missing.")
  if ((await sha256Hex(documentBytes)) !== manifest.documentSha256) {
    throw new BackupError("The backup's records failed their integrity check.")
  }
  const state = parseClinicState(JSON.parse(new TextDecoder().decode(documentBytes)))
  if (!state) throw new BackupError("The backup's records are not a clinic document.")

  // A v2 backup must carry pharmacy records that pass their hash and the
  // pharmacy guard before anything is written; a v1 backup has none, so
  // the caller leaves the current pharmacy document untouched.
  const hasPharmacyRecords = manifest.version >= BACKUP_FORMAT_VERSION
  let pharmacyState: PharmacyState | null = null
  if (hasPharmacyRecords) {
    const pharmacyBytes = entries[PHARMACY_ENTRY]
    if (!pharmacyBytes || !manifest.pharmacySha256) throw new BackupError("The backup's pharmacy records are missing.")
    if ((await sha256Hex(pharmacyBytes)) !== manifest.pharmacySha256) {
      throw new BackupError("The backup's pharmacy records failed their integrity check.")
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(new TextDecoder().decode(pharmacyBytes)) as unknown
    } catch {
      throw new BackupError("The backup's records are not a pharmacy document.")
    }
    pharmacyState = parsePharmacyState(parsed)
    if (!pharmacyState) throw new BackupError("The backup's records are not a pharmacy document.")
  }

  const verified = await Promise.all(
    manifest.entries.map(async (entry) => {
      const bytes = entries[entry.name]
      if (!bytes || bytes.length !== entry.bytes || (await sha256Hex(bytes)) !== entry.sha256) {
        throw new BackupError(`Backup file ${entry.name} failed its integrity check.`)
      }
      const attachment = attachmentForEntry(state.attachments, entry.name)
      if (!attachment) throw new BackupError(`Backup file ${entry.name} does not belong to the records.`)
      return { attachment, bytes }
    }),
  )

  const attachments = state.attachments.map((attachment) => {
    if (!verified.some((item) => item.attachment.id === attachment.id)) return attachment
    // Desktop (Tauri) keeps the restored attachment's storage identity:
    // its bytes went to the file store under the same `<id>.<ext>` key.
    return isTauriRuntime() ? attachment : { ...attachment, storage: 'local-idb' as const, storageKey: undefined }
  })
  const restored: ClinicState = { ...state, attachments }
  await Promise.all(
    verified.map(async ({ attachment, bytes }) => {
      const stored = await putPhotoBytes(attachment.id, new Blob([bytes as BlobPart], { type: attachment.mime }))
      if (!stored) throw new BackupError(`Could not store ${attachment.caption || 'an attachment'} on this device.`)
    }),
  )
  // Photo bytes from the replaced document are left in place: the browser has
  // no rollback backup (the desktop keeps one), so nothing here is deleted.
  return { manifest, state: restored, pharmacyState, hasPharmacyRecords }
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
