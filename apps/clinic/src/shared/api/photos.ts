import { invoke } from '@tauri-apps/api/core'
import { isTauri } from '@/shared/lib/platform'
import type { Attachment } from '@/shared/domain/types'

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
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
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

const withStore = async <T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open(IDB_NAME, 1)
    open.addEventListener('upgradeneeded', () => open.result.createObjectStore(IDB_STORE))
    open.addEventListener('success', () => resolve(open.result))
    open.addEventListener('error', () => reject(open.error ?? new PhotoError('IndexedDB is unavailable.')))
  })
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, mode)
      const request = run(tx.objectStore(IDB_STORE))
      request.addEventListener('success', () => resolve(request.result))
      request.addEventListener('error', () => reject(request.error ?? new PhotoError('Attachment storage failed.')))
    })
  } finally {
    db.close()
  }
}

// --- put / load / delete ------------------------------------------------------

export interface StoredPhoto {
  storage: Attachment['storage']
  storageKey?: string
  mime: string
  bytes: number
  contentHash: string
}

/** Stores the bytes and returns the metadata the Attachment row should carry. */
export const putPhoto = async (id: string, blob: Blob): Promise<StoredPhoto> => {
  if (blob.size > MAX_DOCUMENT_BYTES) {
    throw new PhotoError('File is larger than 5 MB — compress it or attach a photo instead.')
  }
  const contentHash = await hashBlob(blob)
  if (isTauri()) {
    const dataUrl = await blobToDataUrl(blob)
    const storageKey = await invoke<string>('photo_save_command', { id, dataUrl })
    return { storage: 'local-file', storageKey, mime: blob.type || 'application/octet-stream', bytes: blob.size, contentHash }
  }
  await withStore('readwrite', (store) => store.put(blob, id))
  return { storage: 'local-idb', mime: blob.type || 'application/octet-stream', bytes: blob.size, contentHash }
}

/** An object URL (browser) or data URL (desktop) for <img>/<embed>; the
 * browser caller revokes it when done. Returns null when the bytes are gone. */
export const loadPhotoUrl = async (attachment: Attachment): Promise<string | null> => {
  try {
    if (attachment.storage === 'local-idb') {
      const blob = await withStore<Blob | undefined>('readonly', (store) => store.get(attachment.id) as IDBRequest<Blob | undefined>)
      return blob ? URL.createObjectURL(blob) : null
    }
    if (attachment.storage === 'local-file' && attachment.storageKey) {
      const dataUrl = await invoke<string>('photo_load_command', { key: attachment.storageKey })
      return dataUrl
    }
    return null
  } catch (error) {
    console.error('failed to load attachment bytes', error)
    return null
  }
}

export const deletePhoto = async (attachment: Attachment): Promise<void> => {
  try {
    if (attachment.storage === 'local-idb') {
      await withStore('readwrite', (store) => store.delete(attachment.id))
    } else if (attachment.storage === 'local-file' && attachment.storageKey) {
      await invoke('photo_delete_command', { key: attachment.storageKey })
    }
  } catch (error) {
    console.error('failed to delete attachment bytes', error)
  }
}

const blobToDataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.addEventListener('load', () => resolve(reader.result as string))
    reader.addEventListener('error', () => reject(new PhotoError('Could not read the selected file.')))
    reader.readAsDataURL(blob)
  })
