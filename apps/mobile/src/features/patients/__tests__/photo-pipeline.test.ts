import { MAX_DOCUMENT_BYTES, type Attachment } from '@groundwork/clinic-core'
import { createMemoryPhotoStore, memoryFingerprintPort } from '../../../platform/memory'
import type { PhotoCandidate } from '../../../store/mobile-store'
import { PhotoRefusal, sharesStoredBytes, validatePhotoCandidate } from '../photo-pipeline'

const candidate = (overrides: Partial<PhotoCandidate> = {}): PhotoCandidate => ({
  uri: 'file:///tmp/photo.jpg',
  bytes: new Uint8Array([1, 2, 3]),
  mime: 'image/jpeg',
  width: 1600,
  height: 1200,
  ...overrides,
})

const attachment = (overrides: Partial<Attachment> = {}): Attachment => ({
  id: 'att-1',
  patientId: 'p1',
  kind: 'photo',
  caption: '',
  mime: 'image/jpeg',
  bytes: 3,
  storage: 'local-file',
  storageKey: 'memory://hash.jpg',
  contentHash: 'hash-1',
  createdAt: '2026-12-16T00:00:00Z',
  ...overrides,
})

describe('validatePhotoCandidate (pre-write validation, issue #112)', () => {
  it('accepts a valid photo and returns its SHA-256 dedupe key', async () => {
    const bytes = new Uint8Array([9, 8, 7])
    const validated = await validatePhotoCandidate(candidate({ bytes }), [], 'p1', memoryFingerprintPort)
    expect(validated.contentHash).toBe(await memoryFingerprintPort.sha256Hex(bytes))
    expect(validated.size).toBe(3)
    expect(validated.mime).toBe('image/jpeg')
  })

  it('refuses the same bytes twice for one patient with the duplicate code', async () => {
    const bytes = new Uint8Array([1, 2, 3])
    const hash = await memoryFingerprintPort.sha256Hex(bytes)
    const existing = [attachment({ contentHash: hash })]
    await expect(validatePhotoCandidate(candidate({ bytes }), existing, 'p1', memoryFingerprintPort)).rejects.toMatchObject({
      code: 'attachment.duplicate',
    })
    await expect(validatePhotoCandidate(candidate({ bytes }), existing, 'p1', memoryFingerprintPort)).rejects.toBeInstanceOf(PhotoRefusal)
  })

  it('allows the same bytes for a different patient (dedupe is per-patient, reducer parity)', async () => {
    const bytes = new Uint8Array([1, 2, 3])
    const hash = await memoryFingerprintPort.sha256Hex(bytes)
    const existing = [attachment({ contentHash: hash })]
    await expect(validatePhotoCandidate(candidate({ bytes }), existing, 'p2', memoryFingerprintPort)).resolves.toMatchObject({
      contentHash: hash,
    })
  })

  it('refuses an oversized file with the too-large code before any hashing write', async () => {
    const big = new Uint8Array(MAX_DOCUMENT_BYTES + 1)
    await expect(validatePhotoCandidate(candidate({ bytes: big }), [], 'p1', memoryFingerprintPort)).rejects.toMatchObject({
      code: 'photo.too_large',
    })
  })

  it.each([
    ['empty bytes', candidate({ bytes: new Uint8Array([]) })],
    ['non-image mime', candidate({ mime: 'application/pdf' })],
    ['zero width', candidate({ width: 0 })],
    ['zero height', candidate({ height: 0 })],
    ['non-finite width', candidate({ width: Number.NaN })],
  ])('refuses %s as invalid', async (_label, invalid) => {
    await expect(validatePhotoCandidate(invalid, [], 'p1', memoryFingerprintPort)).rejects.toMatchObject({ code: 'photo.invalid' })
  })

  it('validation itself holds no store: a refusal happens before putPhoto exists', async () => {
    const photos = createMemoryPhotoStore()
    await expect(validatePhotoCandidate(candidate({ mime: 'text/plain' }), [], 'p1', memoryFingerprintPort)).rejects.toBeInstanceOf(PhotoRefusal)
    expect(await photos.loadPhoto('memory://anything.jpg')).toBeNull()
  })
})

describe('sharesStoredBytes', () => {
  it('is true when another attachment shares the storage key or content hash', () => {
    const first = attachment({ id: 'a1' })
    const byKey = attachment({ id: 'a2', storageKey: 'memory://hash.jpg', contentHash: 'other' })
    const byHash = attachment({ id: 'a3', storageKey: 'memory://other.jpg', contentHash: 'hash-1' })
    expect(sharesStoredBytes([first, byKey], first)).toBe(true)
    expect(sharesStoredBytes([first, byHash], first)).toBe(true)
  })

  it('is false for the only attachment pointing at the bytes', () => {
    const first = attachment({ id: 'a1' })
    const unrelated = attachment({ id: 'a2', storageKey: 'memory://x.jpg', contentHash: 'x' })
    expect(sharesStoredBytes([first, unrelated], first)).toBe(false)
    expect(sharesStoredBytes([first], first)).toBe(false)
  })
})
