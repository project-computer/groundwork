import * as Crypto from 'expo-crypto'
import { EncodingType, getInfoAsync, makeDirectoryAsync, Paths, readAsStringAsync, writeAsStringAsync } from 'expo-file-system'
import { base64ToBytes, sha256Hex } from './bytes'

/**
 * Local photo files (Phase 5): bytes live in the app's document directory,
 * metadata in the clinic document — the same split as desktop. Bytes do not
 * sync between devices yet (same limitation as desktop today); the UI must
 * say so rather than imply the clinic PC receives them.
 */

const photosDir = (): string => {
  const base = Paths.document.uri.endsWith('/') ? Paths.document.uri : `${Paths.document.uri}/`
  return `${base}photos/`
}

const ensurePhotosDir = async (): Promise<void> => {
  await makeDirectoryAsync(photosDir(), { intermediates: true }).catch(() => undefined)
}

export interface SavedPhoto {
  storageKey: string
  bytes: number
  contentHash: string
}

export const savePhotoFromBase64 = async (base64: string): Promise<SavedPhoto> => {
  await ensurePhotosDir()
  const storageKey = `${Crypto.randomUUID()}.jpg`
  await writeAsStringAsync(`${photosDir()}${storageKey}`, base64, { encoding: EncodingType.Base64 })
  const bytes = base64ToBytes(base64)
  return { storageKey, bytes: bytes.length, contentHash: sha256Hex(bytes) }
}

export const photoUri = (storageKey: string): string => `${photosDir()}${storageKey}`

export const photoExists = async (storageKey: string): Promise<boolean> => {
  try {
    const info = await getInfoAsync(photoUri(storageKey))
    return info.exists
  } catch {
    return false
  }
}

export const readPhotoBase64 = async (storageKey: string): Promise<string | null> => {
  try {
    return await readAsStringAsync(photoUri(storageKey), { encoding: EncodingType.Base64 })
  } catch {
    return null
  }
}
