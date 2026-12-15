import { describe, expect, it } from '@jest/globals'
import { unzipSync } from 'fflate'
import { createEmptyClinicState } from '@clinic-core/domain/types'
import { buildBackupZip } from '../backup'
import { bytesToBase64, sha256Hex, utf8Bytes } from '../bytes'

describe('buildBackupZip', () => {
  it('writes a vetcare-backup v1 manifest whose hashes verify', async () => {
    const document = createEmptyClinicState()
    document.attachments = [
      {
        id: 'a-1',
        patientId: 'p-1',
        kind: 'photo',
        caption: '',
        mime: 'image/jpeg',
        bytes: 3,
        storage: 'local-file',
        storageKey: 'photo-1.jpg',
        createdAt: '2026-12-15T00:00:00.000Z',
      },
      {
        id: 'a-2',
        patientId: 'p-1',
        kind: 'photo',
        caption: '',
        mime: 'image/jpeg',
        bytes: 3,
        storage: 'local-file',
        storageKey: 'missing.jpg',
        createdAt: '2026-12-15T00:00:00.000Z',
      },
    ]
    const zip = await buildBackupZip(document, async (key) => (key === 'photo-1.jpg' ? bytesToBase64(utf8Bytes('abc')) : null))
    const files = unzipSync(zip)
    const manifest = JSON.parse(new TextDecoder().decode(files['manifest.json']!)) as {
      format: string
      documentSha256: string
      entries: { name: string; bytes: number; sha256: string }[]
      missing: string[]
    }
    expect(manifest.format).toBe('vetcare-backup')
    expect(manifest.documentSha256).toBe(sha256Hex(utf8Bytes(JSON.stringify(document))))
    expect(manifest.entries).toEqual([
      { name: 'photos/photo-1.jpg', bytes: 3, sha256: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad' },
    ])
    expect(manifest.missing).toEqual(['missing.jpg'])
    expect(new TextDecoder().decode(files['document.json']!)).toBe(JSON.stringify(document))
  })
})
