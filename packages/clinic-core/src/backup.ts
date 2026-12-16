import { unzipSync, zipSync } from 'fflate'
import { parseClinicState, parsePharmacyState } from './domain/guards'
import { extensionForMime } from './photos'
import type { PharmacyState } from './domain/pharmacy-document'
import type { Attachment, ClinicState } from './domain/types'
import type { FingerprintPort } from './ports'

/**
 * Backup container (docs/BACKEND.md B1.1): one ZIP holding the clinic
 * document, the pharmacy document (format v2) and every attachment file,
 * restorable on any device. A v1 clinic-only backup still restores and
 * leaves the pharmacy document untouched (callers keep theirs). This is
 * the pure core — bytes in, bytes out; photo bytes enter through
 * `BackupPhotoSource` and hashes through `FingerprintPort`, so the web,
 * Tauri and Expo builds pack and verify the identical container. The
 * manifest schema is shared with Rust: `BackupManifest` in backup.rs
 * serializes exactly these camelCase fields, and a fixture pins both
 * sides.
 */

export const BACKUP_FORMAT = 'vetcare-backup'
/** Current container version: clinic + pharmacy documents. Version 1 was
 * clinic-only and still restores (see `unpackBackupContainer`). */
export const BACKUP_FORMAT_VERSION = 2
export const PHARMACY_ENTRY = 'pharmacy.json'
const CLINIC_ENTRY = 'document.json'
const MANIFEST_ENTRY = 'manifest.json'

export class BackupError extends Error {}

export interface BackupEntry {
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

/** Photo bytes behind the container: the platform store answers per Attachment. */
export interface BackupPhotoSource {
  loadPhotoBytes(attachment: Attachment): Promise<Uint8Array | null>
}

export interface PackBackupInput {
  state: ClinicState
  /** The pharmacy document to carry (v2); null/omitted packs the v1 container. */
  pharmacy?: PharmacyState | null
  /** The calling app's version, stamped into the manifest (single-sourced per app). */
  appVersion: string
  createdAt?: string
  /** ZIP entry timestamps; defaults to now. */
  mtime?: Date
  photos: BackupPhotoSource
  /** Which attachments to pack; defaults to all. Ones whose bytes are gone land in `missing`. */
  includeAttachment?: (attachment: Attachment) => boolean
}

export interface PackedBackup {
  archive: Uint8Array
  manifest: BackupManifest
}

/** What a verified container carries back: documents parsed, every photo hash-checked. */
export interface UnpackedBackup {
  manifest: BackupManifest
  state: ClinicState
  /** The restored pharmacy document, or null for a v1 clinic-only backup
   * (which leaves the current pharmacy document untouched). */
  pharmacyState: PharmacyState | null
  /** Whether the backup carried pharmacy records that were restored. */
  hasPharmacyRecords: boolean
  /** Verified attachment bytes, in manifest order, ready to store. */
  photos: { attachment: Attachment; bytes: Uint8Array }[]
}

const countsOf = (state: object): Record<string, number> =>
  Object.fromEntries(Object.entries(state).map(([key, value]) => [key, Array.isArray(value) ? value.length : 1]))

/** The attachment a container entry belongs to: by storage key, else by id. */
const attachmentForEntry = (attachments: Attachment[], name: string): Attachment | undefined => {
  const key = name.replace(/^photos\//, '')
  const stem = key.includes('.') ? key.slice(0, key.lastIndexOf('.')) : key
  return attachments.find((attachment) => attachment.storageKey === key || attachment.id === stem)
}

/** Packs the documents and photo bytes into the shared container. The
 * pharmacy document rides along (format v2) when one is passed in. */
export const packBackupContainer = async (
  fingerprint: FingerprintPort,
  input: PackBackupInput,
): Promise<PackedBackup> => {
  const { state, appVersion, photos } = input
  const pharmacyState = input.pharmacy ?? null
  const pharmacyBytes = pharmacyState ? new TextEncoder().encode(JSON.stringify(pharmacyState, null, 2)) : undefined
  const documentBytes = new TextEncoder().encode(JSON.stringify(state, null, 2))
  const files: Record<string, [Uint8Array, { level: 0 }]> = {}
  const entries: BackupEntry[] = []
  const missing: string[] = []
  const included = state.attachments.filter((attachment) => input.includeAttachment?.(attachment) ?? true)
  // Read the photo bytes in parallel; entries keep the document's order.
  const packed = await Promise.all(
    included.map(async (attachment) => {
      const bytes = await photos.loadPhotoBytes(attachment)
      if (!bytes) return { attachment, file: null }
      const name = `photos/${attachment.id}.${extensionForMime(attachment.mime)}`
      return { attachment, file: { name, bytes, sha256: await fingerprint.sha256Hex(bytes) } }
    }),
  )
  for (const { attachment, file } of packed) {
    if (!file) {
      missing.push(attachment.id)
      continue
    }
    files[file.name] = [file.bytes, { level: 0 }]
    entries.push({ name: file.name, bytes: file.bytes.length, sha256: file.sha256 })
  }
  const manifest: BackupManifest = {
    format: BACKUP_FORMAT,
    version: pharmacyBytes ? BACKUP_FORMAT_VERSION : 1,
    createdAt: input.createdAt ?? new Date().toISOString(),
    appVersion,
    clinic: { id: state.clinic.id, name: state.clinic.name },
    counts: countsOf(state),
    ...(pharmacyState && pharmacyBytes
      ? {
          pharmacy: { id: pharmacyState.pharmacy.id, name: pharmacyState.pharmacy.name },
          pharmacyCounts: countsOf(pharmacyState),
          pharmacySha256: await fingerprint.sha256Hex(pharmacyBytes),
        }
      : {}),
    documentSha256: await fingerprint.sha256Hex(documentBytes),
    entries,
    missing,
  }
  const archive = zipSync(
    {
      [MANIFEST_ENTRY]: [new TextEncoder().encode(JSON.stringify(manifest, null, 2)), { level: 0 }],
      [CLINIC_ENTRY]: [documentBytes, { level: 0 }],
      ...(pharmacyBytes ? { [PHARMACY_ENTRY]: [pharmacyBytes, { level: 0 }] as [Uint8Array, { level: 0 }] } : {}),
      ...files,
    },
    { mtime: input.mtime ?? new Date() },
  )
  return { archive, manifest }
}

const readArchive = (
  archive: Uint8Array,
  appVersion: string,
): { manifest: BackupManifest; entries: Record<string, Uint8Array> } => {
  let entries: Record<string, Uint8Array>
  try {
    entries = unzipSync(archive)
  } catch {
    throw new BackupError('This file is not a readable backup.')
  }
  const manifestBytes = entries[MANIFEST_ENTRY]
  if (!manifestBytes) throw new BackupError('This file is not a VetCare backup.')
  let manifest: BackupManifest
  try {
    manifest = JSON.parse(new TextDecoder().decode(manifestBytes)) as BackupManifest
  } catch {
    throw new BackupError('This file is not a VetCare backup (manifest unreadable).')
  }
  if (manifest.format !== BACKUP_FORMAT) throw new BackupError('This file is not a VetCare backup.')
  if (manifest.version > BACKUP_FORMAT_VERSION) throw new BackupError('This backup comes from a newer VetCare format — update VetCare first.')
  if (manifest.appVersion.localeCompare(appVersion, undefined, { numeric: true }) > 0) {
    throw new BackupError(`This backup was made by VetCare ${manifest.appVersion} — update VetCare first.`)
  }
  return { manifest, entries }
}

/** Reads the manifest only, so the clinic can see what a restore would bring
 * before anything changes. Throws `BackupError` for foreign/newer files. */
export const inspectBackupContainer = (archive: Uint8Array, appVersion: string): BackupManifest =>
  readArchive(archive, appVersion).manifest

/**
 * Verifies a container end to end — document and pharmacy hashes, both
 * document guards, every photo entry's size and hash — and returns the
 * parsed documents plus the verified photo bytes. Nothing is written
 * anywhere; the caller stores `photos` only after this resolves, so a
 * tampered backup changes nothing (verify-before-replace).
 */
export const unpackBackupContainer = async (
  fingerprint: FingerprintPort,
  archive: Uint8Array,
  appVersion: string,
): Promise<UnpackedBackup> => {
  const { manifest, entries } = readArchive(archive, appVersion)
  const documentBytes = entries[CLINIC_ENTRY]
  if (!documentBytes) throw new BackupError("The backup's records are missing.")
  if ((await fingerprint.sha256Hex(documentBytes)) !== manifest.documentSha256) {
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
    if ((await fingerprint.sha256Hex(pharmacyBytes)) !== manifest.pharmacySha256) {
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
      if (!bytes || bytes.length !== entry.bytes || (await fingerprint.sha256Hex(bytes)) !== entry.sha256) {
        throw new BackupError(`Backup file ${entry.name} failed its integrity check.`)
      }
      const attachment = attachmentForEntry(state.attachments, entry.name)
      if (!attachment) throw new BackupError(`Backup file ${entry.name} does not belong to the records.`)
      return { attachment, bytes }
    }),
  )

  return { manifest, state, pharmacyState, hasPharmacyRecords, photos: verified }
}
