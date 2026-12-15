import { strToU8, zipSync } from 'fflate'
import * as Sharing from 'expo-sharing'
import { EncodingType, Paths, writeAsStringAsync } from 'expo-file-system'
import { CLINIC_STATE_COLLECTIONS, type ClinicState } from '@clinic-core/domain/types'
import { base64ToBytes, bytesToBase64, sha256Hex, utf8Bytes } from './bytes'
import { readPhotoBase64 } from './photos'

/**
 * Mobile backup export (Phase 5, T5.4): the same `vetcare-backup` v1 ZIP the
 * desktop writes — manifest.json + document.json + photos/<storageKey> —
 * so a phone backup restores on desktop and vice versa (clinic document).
 * Pharmacy backup/restore parity (T5.2) is a separate cross-platform task.
 */

export interface BackupManifestEntry {
  name: string
  bytes: number
  sha256: string
}

export const buildBackupZip = async (
  document: ClinicState,
  readPhoto: (storageKey: string) => Promise<string | null> = readPhotoBase64,
): Promise<Uint8Array> => {
  const files: Record<string, Uint8Array> = {}
  const entries: BackupManifestEntry[] = []
  const missing: string[] = []
  for (const attachment of document.attachments) {
    if (attachment.storage !== 'local-file' || !attachment.storageKey) continue
    const name = `photos/${attachment.storageKey}`
    const base64 = await readPhoto(attachment.storageKey)
    if (base64 === null) {
      missing.push(attachment.storageKey)
      continue
    }
    const bytes = base64ToBytes(base64)
    files[name] = bytes
    entries.push({ name, bytes: bytes.length, sha256: sha256Hex(bytes) })
  }
  const documentJson = JSON.stringify(document)
  const counts = Object.fromEntries(CLINIC_STATE_COLLECTIONS.map((key) => [key, document[key].length]))
  const manifest = {
    format: 'vetcare-backup',
    version: 1,
    createdAt: new Date().toISOString(),
    appVersion: '0.1.0',
    clinic: { id: document.clinic.id, name: document.clinic.name },
    counts,
    documentSha256: sha256Hex(utf8Bytes(documentJson)),
    entries,
    missing,
  }
  files['manifest.json'] = strToU8(JSON.stringify(manifest))
  files['document.json'] = strToU8(documentJson)
  return zipSync(files, { level: 0 })
}

export const shareClinicBackup = async (document: ClinicState): Promise<void> => {
  const zip = await buildBackupZip(document)
  const base = Paths.cache.uri.endsWith('/') ? Paths.cache.uri : `${Paths.cache.uri}/`
  const uri = `${base}vetcare-backup-${new Date().toISOString().slice(0, 10)}.zip`
  await writeAsStringAsync(uri, bytesToBase64(zip), { encoding: EncodingType.Base64 })
  await Sharing.shareAsync(uri, { mimeType: 'application/zip', dialogTitle: 'VetCare backup' })
}
