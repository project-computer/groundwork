import { unzipSync, zipSync } from 'fflate'
import { sha256Hex } from '@/shared/lib/hash'
import { isTauriRuntime } from '@/shared/lib/platform'
import { parseClinicState } from './persistence'
import { loadPhotoBlob, putPhotoBytes } from './photos'
import type { Attachment, ClinicState } from '@/shared/domain/types'

/**
 * Backup seam (docs/BACKEND.md B1.1): one file holding the clinic document
 * and every attachment file, restorable on any device. The browser build
 * packs and unpacks the container in TypeScript with fflate, storing photo
 * bytes in IndexedDB; the native apps pack the same container in Rust
 * (`core/vetcare-storage`). UI and store never see a ZIP.
 *
 * The manifest schema is shared with Rust: `BackupManifest` in backup.rs
 * serializes exactly these camelCase fields, and a fixture pins both sides.
 */

/** Kept in step with package.json / Cargo.toml; only the browser build
 * compares versions itself (the desktop compares in Rust). */
const APP_VERSION = '0.6.0'

const BACKUP_FORMAT = 'vetcare-backup'
const BACKUP_FORMAT_VERSION = 1

/** Upper bounds for opening a backup in the browser, so a crafted archive
 * (zip bomb) or an accidentally huge file fails cleanly instead of exhausting
 * the tab's memory. */
const MAX_BACKUP_FILE_BYTES = 512 * 1024 * 1024
const MAX_BACKUP_UNPACKED_BYTES = 1024 * 1024 * 1024
const MAX_BACKUP_ENTRIES = 10_000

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
  documentSha256: string
  entries: BackupEntry[]
  /** Attachment ids whose bytes were already gone when the backup was made. */
  missing: string[]
}

export interface RestoreOutcome {
  manifest: BackupManifest
  state: ClinicState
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

const countsOf = (state: ClinicState): Record<string, number> =>
  Object.fromEntries(Object.entries(state).map(([key, value]) => [key, Array.isArray(value) ? value.length : 1]))

/** The attachment a container entry belongs to: by storage key, else by id. */
const attachmentForEntry = (attachments: Attachment[], name: string): Attachment | undefined => {
  const key = name.replace(/^photos\//, '')
  const stem = key.includes('.') ? key.slice(0, key.lastIndexOf('.')) : key
  return attachments.find((attachment) => attachment.storageKey === key || attachment.id === stem)
}

// --- the browser build -------------------------------------------------------

/** Packs the document and the IndexedDB photo bytes into the same container
 * the desktop writes, then downloads it. */
const createBackupWeb = async (state: ClinicState): Promise<string> => {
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
    version: BACKUP_FORMAT_VERSION,
    createdAt: new Date().toISOString(),
    appVersion: APP_VERSION,
    clinic: { id: state.clinic.id, name: state.clinic.name },
    counts: countsOf(state),
    documentSha256: await sha256Hex(documentBytes),
    entries,
    missing,
  }
  const archive = zipSync(
    {
      'manifest.json': [new TextEncoder().encode(JSON.stringify(manifest, null, 2)), { level: 0 }],
      'document.json': [documentBytes, { level: 0 }],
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
  if (file.size > MAX_BACKUP_FILE_BYTES) {
    throw new BackupError('This backup file is too large to open on this device.')
  }
  let entries: Record<string, Uint8Array>
  let tooLarge = false
  try {
    let unpacked = 0
    let count = 0
    entries = unzipSync(new Uint8Array(await file.arrayBuffer()), {
      filter: (entry) => {
        count += 1
        unpacked += entry.originalSize
        if (count > MAX_BACKUP_ENTRIES || unpacked > MAX_BACKUP_UNPACKED_BYTES) {
          tooLarge = true
          return false
        }
        return true
      },
    })
  } catch {
    throw new BackupError('This file is not a readable backup.')
  }
  if (tooLarge) throw new BackupError('This backup is too large to open on this device.')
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
  return { manifest, state: restored }
}

// --- the public seam ---------------------------------------------------------

/** Writes a backup of the current document and downloads it. */
export const createBackup = async (state: ClinicState): Promise<string | null> =>
  createBackupWeb(state)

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

/** Local daily snapshots are a native-app feature (the browser keeps none,
 * so the list is always empty here and the settings panel hides it). */
export const listSnapshots = async (): Promise<SnapshotSummary[]> => []

export const inspectSnapshot = async (_snapshot: SnapshotSummary): Promise<BackupManifest> => {
  throw new BackupError('Snapshots are kept by the native apps, not the browser.')
}

export const restoreSnapshot = async (_snapshot: SnapshotSummary): Promise<RestoreOutcome> => {
  throw new BackupError('Snapshots are kept by the native apps, not the browser.')
}

export interface DatabaseStatus {
  ok: boolean
  recoveredFrom: string | null
}

/** Local database health (native apps only; the browser has no database). */
export const databaseStatus = async (): Promise<DatabaseStatus | null> => null

/** Attachment files that have disappeared (native apps only). */
export const missingAttachmentFiles = async (): Promise<string[]> => []
