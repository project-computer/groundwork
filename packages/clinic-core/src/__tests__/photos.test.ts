import { describe, expect, it } from 'vitest'
import {
  assertWithinDocumentLimit,
  contentHashOf,
  extensionForMime,
  MAX_DOCUMENT_BYTES,
  PHOTO_JPEG_QUALITY,
  PHOTO_MAX_EDGE_PX,
  PhotoError,
  photoKeyCandidates,
  scaledPhotoSize,
} from '../photos'
import type { Attachment } from '../domain/types'
import type { FingerprintPort } from '../ports'

/**
 * Attachment rules, moved here from the desktop `photos.ts` adapter in the
 * Phase 1 extraction (issue #110): the 1600 px long edge, the 5 MiB
 * document limit, the SHA-256 dedupe key and the storage-key candidates.
 * Byte storage itself stays behind `PhotoStorePort` on each platform.
 */

const attachment = (overrides: Partial<Attachment> = {}): Attachment => ({
  id: 'att-1',
  patientId: 'p-1',
  kind: 'photo',
  caption: '',
  mime: 'image/jpeg',
  bytes: 4,
  storage: 'local-file',
  contentHash: '',
  createdAt: '2026-12-14T00:00:00Z',
  ...overrides,
})

describe('photo limits', () => {
  it('pins the long edge, JPEG quality and document size limit', () => {
    expect(PHOTO_MAX_EDGE_PX).toBe(1600)
    expect(PHOTO_JPEG_QUALITY).toBe(0.82)
    expect(MAX_DOCUMENT_BYTES).toBe(5 * 1024 * 1024)
  })

  it('accepts a document at the limit and refuses one over it', () => {
    expect(() => assertWithinDocumentLimit(MAX_DOCUMENT_BYTES)).not.toThrow()
    expect(() => assertWithinDocumentLimit(MAX_DOCUMENT_BYTES + 1)).toThrow(PhotoError)
    expect(() => assertWithinDocumentLimit(MAX_DOCUMENT_BYTES + 1)).toThrow(/larger than 5 MB/)
  })
})

describe('scaledPhotoSize', () => {
  it('downscales the long edge to the cap, preserving aspect', () => {
    expect(scaledPhotoSize(3200, 2400)).toEqual({ width: 1600, height: 1200 })
    expect(scaledPhotoSize(1200, 4800)).toEqual({ width: 400, height: 1600 })
  })

  it('never upscales a smaller image', () => {
    expect(scaledPhotoSize(800, 600)).toEqual({ width: 800, height: 600 })
    expect(scaledPhotoSize(1600, 1600)).toEqual({ width: 1600, height: 1600 })
  })

  it('honours an explicit cap', () => {
    expect(scaledPhotoSize(3200, 2400, 800)).toEqual({ width: 800, height: 600 })
  })
})

describe('extensionForMime', () => {
  it('maps the known mime types and falls back to bin', () => {
    expect(extensionForMime('image/jpeg')).toBe('jpg')
    expect(extensionForMime('image/png')).toBe('png')
    expect(extensionForMime('image/webp')).toBe('webp')
    expect(extensionForMime('image/gif')).toBe('gif')
    expect(extensionForMime('application/pdf')).toBe('pdf')
    expect(extensionForMime('application/octet-stream')).toBe('bin')
    expect(extensionForMime('')).toBe('bin')
  })
})

describe('photoKeyCandidates', () => {
  it('puts the stored key first, then every known extension', () => {
    expect(photoKeyCandidates(attachment({ storageKey: 'att-1.jpg' }))).toEqual([
      'att-1.jpg',
      'att-1.png',
      'att-1.webp',
      'att-1.gif',
      'att-1.pdf',
      'att-1.bin',
    ])
  })

  it('works without a stored key (restored attachments)', () => {
    expect(photoKeyCandidates(attachment())).toEqual([
      'att-1.jpg',
      'att-1.png',
      'att-1.webp',
      'att-1.gif',
      'att-1.pdf',
      'att-1.bin',
    ])
  })

  it('deduplicates a stored key that repeats a generated candidate', () => {
    const keys = photoKeyCandidates(attachment({ storageKey: 'att-1.png' }))
    expect(keys).toHaveLength(6)
    expect(keys[0]).toBe('att-1.png')
    expect(new Set(keys).size).toBe(keys.length)
  })
})

describe('contentHashOf', () => {
  it('hashes the bytes through the fingerprint port (the dedupe key)', async () => {
    const seen: Uint8Array[] = []
    const fingerprint: FingerprintPort = {
      fingerprint: () => '',
      sha256Hex: async (bytes) => {
        seen.push(bytes)
        return 'hash-1'
      },
    }
    const bytes = new Uint8Array([1, 2, 3])
    await expect(contentHashOf(bytes, fingerprint)).resolves.toBe('hash-1')
    expect(seen).toEqual([bytes])

    // The same bytes hash the same on every platform: retries never duplicate.
    await expect(contentHashOf(bytes, fingerprint)).resolves.toBe('hash-1')
  })
})
