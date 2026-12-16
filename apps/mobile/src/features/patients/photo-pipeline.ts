import {
  assertWithinDocumentLimit,
  PhotoError,
  type Attachment,
  type FingerprintPort,
} from '@groundwork/clinic-core'
import type { PhotoCandidate } from '../../store/mobile-store'

// Validation precedes putPhoto: a refusal must write no bytes (mobile keys are content-addressed).

export type PhotoRefusalCode = 'photo.invalid' | 'photo.too_large' | 'attachment.duplicate'

export class PhotoRefusal extends Error {
  readonly code: PhotoRefusalCode

  constructor(code: PhotoRefusalCode, message: string) {
    super(message)
    this.code = code
  }
}

const PHOTO_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif'])

export interface ValidatedPhoto {
  bytes: Uint8Array
  mime: string
  contentHash: string
  size: number
}

// Refusals carry the stable code the UI translates.
export const validatePhotoCandidate = async (
  candidate: PhotoCandidate,
  attachments: Attachment[],
  patientId: string,
  fingerprint: FingerprintPort,
): Promise<ValidatedPhoto> => {
  if (
    candidate.bytes.length === 0 ||
    !PHOTO_MIMES.has(candidate.mime) ||
    !Number.isFinite(candidate.width) ||
    !Number.isFinite(candidate.height) ||
    candidate.width <= 0 ||
    candidate.height <= 0
  ) {
    throw new PhotoRefusal('photo.invalid', 'That file is not a supported photo.')
  }
  try {
    assertWithinDocumentLimit(candidate.bytes.length)
  } catch (error) {
    if (error instanceof PhotoError) throw new PhotoRefusal('photo.too_large', error.message)
    throw error
  }
  const contentHash = await fingerprint.sha256Hex(candidate.bytes)
  if (attachments.some((attachment) => attachment.patientId === patientId && attachment.contentHash === contentHash)) {
    throw new PhotoRefusal('attachment.duplicate', 'This exact photo is already attached to this patient.')
  }
  return { bytes: candidate.bytes, mime: candidate.mime, contentHash, size: candidate.bytes.length }
}

// Shared bytes must survive removing only one Attachment.
export const sharesStoredBytes = (attachments: Attachment[], attachment: Attachment): boolean =>
  attachments.some(
    (other) =>
      other.id !== attachment.id &&
      ((attachment.storageKey !== undefined && other.storageKey === attachment.storageKey) ||
        (Boolean(attachment.contentHash) && other.contentHash === attachment.contentHash)),
  )
