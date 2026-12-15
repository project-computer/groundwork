import { base64ToBytes, bytesToBase64 } from '../base64'
import { createMemoryPersistence, createMemoryPhotoStore, createMemoryTokenStore, memoryFingerprintPort } from '../memory'
import { sha256Hex } from '../sha256'

describe('base64 conversion (FileSystem byte bridge)', () => {
  it('encodes known vectors', () => {
    expect(bytesToBase64(new Uint8Array([]))).toBe('')
    expect(bytesToBase64(new Uint8Array([104, 101, 108, 108, 111]))).toBe('aGVsbG8=')
    expect(bytesToBase64(new Uint8Array([255]))).toBe('/w==')
  })

  it('round-trips arbitrary bytes at every padding length', () => {
    for (const size of [0, 1, 2, 3, 4, 5, 16, 255]) {
      const bytes = Uint8Array.from({ length: size }, (_v, i) => (i * 37 + size) % 256)
      expect(Array.from(base64ToBytes(bytesToBase64(bytes)))).toEqual(Array.from(bytes))
    }
  })
})

describe('in-memory ports', () => {
  it('persistence and token store round-trip', async () => {
    const persistence = createMemoryPersistence<string>()
    expect(await persistence.load()).toBeNull()
    await persistence.save('doc')
    await expect(persistence.load()).resolves.toBe('doc')

    const tokens = createMemoryTokenStore()
    await tokens.setToken('k', 'v')
    await expect(tokens.getToken('k')).resolves.toBe('v')
    await tokens.deleteToken('k')
    await expect(tokens.getToken('k')).resolves.toBeNull()
  })

  it('photo store dedupes by content hash', async () => {
    const photos = createMemoryPhotoStore()
    const bytes = new Uint8Array([1, 2, 3])
    const first = await photos.putPhoto(bytes, 'image/jpeg')
    const second = await photos.putPhoto(bytes, 'image/jpeg')
    expect(first.contentHash).toBe(sha256Hex(bytes))
    expect(second.storageKey).toBe(first.storageKey)
    expect(await photos.loadPhoto(first.storageKey)).toEqual(bytes)
    expect(await memoryFingerprintPort.sha256Hex(bytes)).toBe(first.contentHash)
  })
})
