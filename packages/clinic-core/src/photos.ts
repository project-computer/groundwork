import type { Attachment } from './domain/types'
import type { FingerprintPort } from './ports'

/**
 * Attachment (photo) rules shared by every platform (ADR-0046): the pure
 * limits, sizing maths and key naming that used to sit in the desktop
 * `photos.ts` adapter beside IndexedDB/Tauri transports. The bytes
 * themselves still move through `PhotoStorePort` implementations; this
 * module owns only what a photo *is* allowed to be.
 */

/** Captured/selected photos are downscaled to this long edge before storage. */
export const PHOTO_MAX_EDGE_PX = 1600
export const PHOTO_JPEG_QUALITY = 0.82
/** Non-image attachments (documents) larger than this are refused. */
export const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024

export class PhotoError extends Error {}

/** Refuses an attachment over the document limit, with the message the UI shows. */
export const assertWithinDocumentLimit = (size: number): void => {
  if (size > MAX_DOCUMENT_BYTES) {
    throw new PhotoError('File is larger than 5 MB — compress it or attach a photo instead.')
  }
}

/** The size an image scales to under the long-edge cap (never upscaled). */
export const scaledPhotoSize = (
  width: number,
  height: number,
  maxEdge: number = PHOTO_MAX_EDGE_PX,
): { width: number; height: number } => {
  const scale = Math.min(1, maxEdge / Math.max(width, height))
  return { width: Math.round(width * scale), height: Math.round(height * scale) }
}

/** Container/storage file extension for a mime type. */
export const extensionForMime = (mime: string): string => {
  if (mime === 'image/jpeg') return 'jpg'
  if (mime === 'image/png') return 'png'
  if (mime === 'image/webp') return 'webp'
  if (mime === 'image/gif') return 'gif'
  if (mime === 'application/pdf') return 'pdf'
  return 'bin'
}

/** SHA-256 hex digest of the bytes — the retry/dedupe key (the reducer refuses a second row with the same hash). */
export const contentHashOf = (bytes: Uint8Array, fingerprint: FingerprintPort): Promise<string> =>
  fingerprint.sha256Hex(bytes)

/**
 * File-store keys an attachment's bytes may live under: its stored key
 * first, then `<id>.<ext>` for every known extension (a restored
 * attachment may carry no `storageKey`). Deduplicated, order preserved.
 */
export const photoKeyCandidates = (attachment: Attachment): string[] => {
  const keys = [attachment.storageKey, ...['jpg', 'png', 'webp', 'gif', 'pdf', 'bin'].map((ext) => `${attachment.id}.${ext}`)]
  return keys.filter((key, index): key is string => !!key && keys.indexOf(key) === index)
}
