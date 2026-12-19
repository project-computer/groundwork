import type { Attachment } from '@/shared/domain/types'
import { isTauriRuntime } from '@/shared/lib/platform'
import { withStore } from './idb'
import { invokeTauri } from './tauri'

/**
 * Attachment bytes live beside the document, never in it: on the desktop in
 * the app's data directory (`photos/`), in the browser in IndexedDB. The
 * document carries only metadata (types.ts `Attachment`), so a photo is
 * immediately viewable once its bytes are stored here and its row is
 * committed — retrying never re-selects the file, and the content hash keeps
 * retries from duplicating rows.
 *
 * The cloud tier later adds a 'cloud' storage kind and an upload queue;
 * nothing else changes.
 */

const IDB_NAME = 'vetcare-photos'
const IDB_STORE = 'photos'

/** Captured/selected photos are downscaled to this long edge before storage. */
const MAX_EDGE = 1600
const JPEG_QUALITY = 0.82
/** Non-image attachments (documents) larger than this are refused. */
const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024

export class PhotoError extends Error {}

/** SHA-256 hex digest of a blob — the retry/dedup key. */
const hashBlob = async (blob: Blob): Promise<string> => {
  const digest = await crypto.subtle.digest('SHA-256', new Uint8Array(await blob.arrayBuffer()))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** Downscales an image file to `MAX_EDGE` long edge as JPEG. */
export const downscaleImage = async (file: File): Promise<Blob> => {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new PhotoError('This browser cannot process images.')
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY))
  if (!blob) throw new PhotoError('This browser cannot process images.')
  return blob
}

// --- IndexedDB (browser build) ------------------------------------------------

const withPhotoStore = <T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> =>
  withStore(IDB_NAME, IDB_STORE, mode, run)

// --- put / load / delete ------------------------------------------------------

export interface StoredPhoto {
  storage: Attachment['storage']
  storageKey?: string
  mime: string
  bytes: number
  contentHash: string
}

const blobToDataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.addEventListener('load', () => resolve(reader.result as string))
    reader.addEventListener('error', () => reject(new PhotoError('Could not read the selected file.')))
    reader.readAsDataURL(blob)
  })

const dataUrlToBlob = (dataUrl: string): Blob => {
  const [header, payload] = dataUrl.split(',', 2)
  const mime = /data:([^;]*)/.exec(header)?.[1] || 'application/octet-stream'
  const binary = atob(payload)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return new Blob([bytes], { type: mime })
}

/**
 * Tauri photo keys are `<id>.<ext>` (see `photos.rs` in the core); a
 * restored attachment may carry no `storageKey`, so try the known
 * extensions in order and take the first hit.
 */
const photoKeyCandidates = (attachment: Attachment): string[] => {
  const keys = [attachment.storageKey, ...['jpg', 'png', 'webp', 'gif', 'pdf', 'bin'].map((ext) => `${attachment.id}.${ext}`)]
  return keys.filter((key, index): key is string => !!key && keys.indexOf(key) === index)
}

const loadTauriDataUrl = async (attachment: Attachment): Promise<string | null> => {
  for (const key of photoKeyCandidates(attachment)) {
    try {
      // oxlint-disable-next-line no-await-in-loop -- sequential probe: first existing key wins
      return await invokeTauri<string>('photo_load_command', { key })
    } catch {
      // Try the next candidate extension.
    }
  }
  return null
}

/** Stores the bytes and returns the metadata the Attachment row should carry. */
export const putPhoto = async (id: string, blob: Blob): Promise<StoredPhoto> => {
  if (blob.size > MAX_DOCUMENT_BYTES) {
    throw new PhotoError('File is larger than 5 MB — compress it or attach a photo instead.')
  }
  const contentHash = await hashBlob(blob)
  if (isTauriRuntime()) {
    const storageKey = await invokeTauri<string>('photo_save_command', { id, dataUrl: await blobToDataUrl(blob) })
    return { storage: 'local-file', storageKey, mime: blob.type || 'application/octet-stream', bytes: blob.size, contentHash }
  }
  await withPhotoStore('readwrite', (store) => store.put(blob, id))
  return { storage: 'local-idb', mime: blob.type || 'application/octet-stream', bytes: blob.size, contentHash }
}

/** An object URL for <img>/<embed> from the IndexedDB bytes (attachments
 * restored from a desktop backup carry their bytes here under their id);
 * the caller revokes it when done. Returns null when the bytes are gone. */
export const loadPhotoUrl = async (attachment: Attachment): Promise<string | null> => {
  try {
    if (isTauriRuntime()) return loadTauriDataUrl(attachment)
    const blob = await withPhotoStore<Blob | undefined>('readonly', (store) => store.get(attachment.id) as IDBRequest<Blob | undefined>)
    return blob ? URL.createObjectURL(blob) : null
  } catch (error) {
    console.error('failed to load attachment bytes', error)
    return null
  }
}

export const deletePhoto = async (attachment: Attachment): Promise<void> => {
  try {
    if (isTauriRuntime()) {
      for (const key of photoKeyCandidates(attachment)) {
        try {
          // oxlint-disable-next-line no-await-in-loop -- sequential probe: skip keys that don't exist
          await invokeTauri<void>('photo_delete_command', { key })
        } catch {
          // Already gone under this candidate key.
        }
      }
      return
    }
    await withPhotoStore('readwrite', (store) => store.delete(attachment.id))
  } catch (error) {
    console.error('failed to delete attachment bytes', error)
  }
}

/** Raw bytes of a browser-stored attachment — backups pack exactly these. */
export const loadPhotoBlob = async (attachment: Attachment): Promise<Blob | null> => {
  if (isTauriRuntime()) {
    try {
      const dataUrl = await loadTauriDataUrl(attachment)
      return dataUrl ? dataUrlToBlob(dataUrl) : null
    } catch (error) {
      console.error('failed to read attachment bytes', error)
      return null
    }
  }
  if (attachment.storage !== 'local-idb') return null
  try {
    const blob = await withPhotoStore<Blob | undefined>('readonly', (store) => store.get(attachment.id) as IDBRequest<Blob | undefined>)
    return blob ?? null
  } catch (error) {
    console.error('failed to read attachment bytes', error)
    return null
  }
}

/** Writes bytes under an attachment id (restore) and returns whether it worked. */
export const putPhotoBytes = async (id: string, blob: Blob): Promise<boolean> => {
  try {
    if (isTauriRuntime()) {
      await invokeTauri<string>('photo_save_command', { id, dataUrl: await blobToDataUrl(blob) })
      return true
    }
    await withPhotoStore('readwrite', (store) => store.put(blob, id))
    return true
  } catch (error) {
    console.error('failed to store attachment bytes', error)
    return false
  }
}

