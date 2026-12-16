import * as FileSystem from 'expo-file-system/legacy'
import { extensionForMime, type PhotoStorePort } from '@groundwork/clinic-core'
import { sha256Hex } from './sha256'
import { base64ToBytes, bytesToBase64 } from './base64'

// Content-addressed keys; local-only until bytes-sync (ADR-0042(5)).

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
  putPhoto: async (bytes, mime) => {
    const contentHash = sha256Hex(bytes)
    await ensureDir()
    const storageKey = `${photosDir()}${contentHash}.${extensionForMime(mime)}`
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
