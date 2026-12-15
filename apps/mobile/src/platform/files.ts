import * as FileSystem from 'expo-file-system/legacy'
import type { PhotoStorePort } from '@groundwork/clinic-core'
import { sha256Hex } from './sha256'
import { base64ToBytes, bytesToBase64 } from './base64'

/**
 * PhotoStorePort over Expo FileSystem (Phase 2 shell; capture lands in
 * Phase 5): bytes live in <documentDirectory>/photos/, keyed by their
 * SHA-256 content hash (dedupe: the same bytes never store twice).
 * Base64 is the FileSystem string encoding; conversion helpers are pure
 * and unit-tested. The store is device-local until bytes-sync (T5.3) —
 * metadata must never claim cloud storage before bytes are confirmed.
 */

const photosDir = (): string => {
  const base = FileSystem.documentDirectory ?? ''
  return `${base}photos/`
}

let dirReady: Promise<void> | null = null
const ensureDir = (): Promise<void> => {
  dirReady ??= (async () => {
    const info = await FileSystem.getInfoAsync(photosDir())
    if (!info.exists) await FileSystem.makeDirectoryAsync(photosDir(), { intermediates: true })
  })()
  return dirReady
}

export const expoPhotoStore: PhotoStorePort = {
  putPhoto: async (bytes, _mime) => {
    const contentHash = sha256Hex(bytes)
    await ensureDir()
    const storageKey = `${photosDir()}${contentHash}`
    const existing = await FileSystem.getInfoAsync(storageKey)
    if (!existing.exists) {
      await FileSystem.writeAsStringAsync(storageKey, bytesToBase64(bytes), { encoding: FileSystem.EncodingType.Base64 })
    }
    return { storageKey, contentHash, size: bytes.length }
  },
  loadPhoto: async (storageKey) => {
    const info = await FileSystem.getInfoAsync(storageKey)
    if (!info.exists) return null
    const base64 = await FileSystem.readAsStringAsync(storageKey, { encoding: FileSystem.EncodingType.Base64 })
    return base64ToBytes(base64)
  },
  deletePhoto: async (storageKey) => {
    await FileSystem.deleteAsync(storageKey, { idempotent: true })
  },
}
