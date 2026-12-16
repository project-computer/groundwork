import type { Attachment } from './domain/types'
import type { FingerprintPort } from './ports'

const MAX_DOCUMENT_MB = 5
const BYTES_PER_MB = 1024 * 1024

const MIME_EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'application/pdf': 'pdf',
}
const DEFAULT_EXTENSION = 'bin'
const KNOWN_EXTENSIONS = [...new Set([...Object.values(MIME_EXTENSIONS), DEFAULT_EXTENSION])]

export const PHOTO_MAX_EDGE_PX = 1600
export const PHOTO_JPEG_QUALITY = 0.82
export const MAX_DOCUMENT_BYTES = MAX_DOCUMENT_MB * BYTES_PER_MB

export class PhotoError extends Error {}

export const assertWithinDocumentLimit = (size: number): void => {
  if (size > MAX_DOCUMENT_BYTES) {
    throw new PhotoError(`File is larger than ${MAX_DOCUMENT_MB} MB — compress it or attach a photo instead.`)
  }
}

export const scaledPhotoSize = (
  width: number,
  height: number,
  maxEdge: number = PHOTO_MAX_EDGE_PX,
): { width: number; height: number } => {
  const scale = Math.min(1, maxEdge / Math.max(width, height))
  return { width: Math.round(width * scale), height: Math.round(height * scale) }
}

export const extensionForMime = (mime: string): string => MIME_EXTENSIONS[mime] ?? DEFAULT_EXTENSION

export const contentHashOf = (bytes: Uint8Array, fingerprint: FingerprintPort): Promise<string> =>
  fingerprint.sha256Hex(bytes)

export const photoKeyCandidates = (attachment: Attachment): string[] => {
  const keys = [attachment.storageKey, ...KNOWN_EXTENSIONS.map((extension) => `${attachment.id}.${extension}`)]
  return keys.filter((key, index): key is string => !!key && keys.indexOf(key) === index)
}
