import {
  assertWithinDocumentLimit,
  contentHashOf,
  PHOTO_JPEG_QUALITY,
  PhotoError,
  photoKeyCandidates,
  scaledPhotoSize,
} from '@groundwork/clinic-core/photos'
import type { Attachment } from '@/shared/domain/types'
import { fingerprintPort } from '@/shared/lib/hash'
import { isTauriRuntime } from '@/shared/lib/platform'
import { withStore } from './idb'
import { invokeTauri } from './tauri'

export { PhotoError } from '@groundwork/clinic-core/photos'

const IDB_NAME = 'vetcare-photos'
const IDB_STORE = 'photos'

export const downscaleImage = async (file: File): Promise<Blob> => {
  const bitmap = await createImageBitmap(file)
  const size = scaledPhotoSize(bitmap.width, bitmap.height)
  const canvas = document.createElement('canvas')
  canvas.width = size.width
  canvas.height = size.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new PhotoError('This browser cannot process images.')
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', PHOTO_JPEG_QUALITY))
  if (!blob) throw new PhotoError('This browser cannot process images.')
  return blob
}

const withPhotoStore = <T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> =>
  withStore(IDB_NAME, IDB_STORE, mode, run)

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

const loadTauriDataUrl = async (attachment: Attachment): Promise<string | null> => {
  for (const key of photoKeyCandidates(attachment)) {
    try {
      // oxlint-disable-next-line no-await-in-loop -- sequential probe: first existing key wins
      return await invokeTauri<string>('photo_load_command', { key })
    } catch {}
  }
  return null
}

export const putPhoto = async (id: string, blob: Blob): Promise<StoredPhoto> => {
  assertWithinDocumentLimit(blob.size)
  const contentHash = await contentHashOf(new Uint8Array(await blob.arrayBuffer()), fingerprintPort)
  if (isTauriRuntime()) {
    const storageKey = await invokeTauri<string>('photo_save_command', { id, dataUrl: await blobToDataUrl(blob) })
    return { storage: 'local-file', storageKey, mime: blob.type || 'application/octet-stream', bytes: blob.size, contentHash }
  }
  await withPhotoStore('readwrite', (store) => store.put(blob, id))
  return { storage: 'local-idb', mime: blob.type || 'application/octet-stream', bytes: blob.size, contentHash }
}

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
        } catch {}
      }
      return
    }
    await withPhotoStore('readwrite', (store) => store.delete(attachment.id))
  } catch (error) {
    console.error('failed to delete attachment bytes', error)
  }
}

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
