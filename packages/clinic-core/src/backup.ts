import { unzipSync, zipSync } from 'fflate'
import { parseClinicState, parsePharmacyState } from './domain/guards'
import { extensionForMime } from './photos'
import type { PharmacyState } from './domain/pharmacy-document'
import type { Attachment, ClinicState } from './domain/types'
import type { FingerprintPort } from './ports'

export const BACKUP_FORMAT = 'vetcare-backup'
export const BACKUP_FORMAT_VERSION = 2
export const LEGACY_BACKUP_FORMAT_VERSION = 1
export const PHARMACY_ENTRY = 'pharmacy.json'
const CLINIC_ENTRY = 'document.json'
const MANIFEST_ENTRY = 'manifest.json'
const PHOTO_ENTRY_PREFIX = 'photos/'

export class BackupError extends Error {}

export interface BackupEntry {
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
  pharmacy?: { id: string; name: string } | null
  pharmacyCounts?: Record<string, number> | null
  documentSha256: string
  pharmacySha256?: string | null
  entries: BackupEntry[]
  missing: string[]
}

export interface BackupPhotoSource {
  loadPhotoBytes(attachment: Attachment): Promise<Uint8Array | null>
}

export interface PackBackupInput {
  state: ClinicState
  pharmacy?: PharmacyState | null
  appVersion: string
  createdAt?: string
  mtime?: Date
  photos: BackupPhotoSource
  includeAttachment?: (attachment: Attachment) => boolean
}

export interface PackedBackup {
  archive: Uint8Array
  manifest: BackupManifest
}

export interface UnpackedBackup {
  manifest: BackupManifest
  state: ClinicState
  pharmacyState: PharmacyState | null
  hasPharmacyRecords: boolean
  photos: { attachment: Attachment; bytes: Uint8Array }[]
}

const countsOf = (state: object): Record<string, number> =>
  Object.fromEntries(Object.entries(state).map(([key, value]) => [key, Array.isArray(value) ? value.length : 1]))

const attachmentForEntry = (attachments: Attachment[], name: string): Attachment | undefined => {
  const key = name.startsWith(PHOTO_ENTRY_PREFIX) ? name.slice(PHOTO_ENTRY_PREFIX.length) : name
  const stem = key.includes('.') ? key.slice(0, key.lastIndexOf('.')) : key
  return attachments.find((attachment) => attachment.storageKey === key || attachment.id === stem)
}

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
  const packed = await Promise.all(
    included.map(async (attachment) => {
      const bytes = await photos.loadPhotoBytes(attachment)
      if (!bytes) return { attachment, file: null }
      const name = `${PHOTO_ENTRY_PREFIX}${attachment.id}.${extensionForMime(attachment.mime)}`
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
    version: pharmacyBytes ? BACKUP_FORMAT_VERSION : LEGACY_BACKUP_FORMAT_VERSION,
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

export const inspectBackupContainer = (archive: Uint8Array, appVersion: string): BackupManifest =>
  readArchive(archive, appVersion).manifest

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
