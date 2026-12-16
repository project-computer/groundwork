import {
  createEmptyClinicState,
  inspectBackupContainer,
  packBackupContainer,
  PHOTO_MAX_EDGE_PX,
  unpackBackupContainer,
  type Attachment,
} from '@groundwork/clinic-core'
import { memoryFingerprintPort } from '../memory'

/**
 * Import sanity for the backup/photo extraction (issue #110): the mobile
 * app imports the container functions from `@groundwork/clinic-core`
 * directly — pack, inspect and verify-before-unpack round-trip here with
 * the pure-TS fingerprint port, no desktop code involved.
 */

const PHOTO_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4])

const attachment: Attachment = {
  id: 'att-1',
  patientId: 'p-1',
  kind: 'photo',
  caption: 'wound',
  mime: 'image/jpeg',
  bytes: PHOTO_BYTES.length,
  storage: 'local-file',
  storageKey: 'att-1.jpg',
  contentHash: 'aa',
  createdAt: '2026-12-07T09:00:00.000Z',
}

describe('clinic-core backup container (mobile import)', () => {
  it('shares the photo long-edge rule with the desktop', () => {
    expect(PHOTO_MAX_EDGE_PX).toBe(1600)
  })

  it('packs, inspects and unpacks a container from clinic-core alone', async () => {
    const state = {
      ...createEmptyClinicState(() => 'clinic-1'),
      clinic: { ...createEmptyClinicState(() => 'clinic-1').clinic, name: 'Baan Sathorn' },
      attachments: [attachment],
    }
    const packed = await packBackupContainer(memoryFingerprintPort, {
      state,
      appVersion: '0.6.4',
      createdAt: '2026-12-10T09:00:00.000Z',
      photos: { loadPhotoBytes: async (att) => (att.id === 'att-1' ? PHOTO_BYTES : null) },
    })

    expect(inspectBackupContainer(packed.archive, '0.6.4')).toEqual(packed.manifest)
    expect(packed.manifest.entries.map((entry) => entry.name)).toEqual(['photos/att-1.jpg'])

    const unpacked = await unpackBackupContainer(memoryFingerprintPort, packed.archive, '0.6.4')
    expect(unpacked.state.clinic.name).toBe('Baan Sathorn')
    expect(unpacked.photos[0].bytes).toEqual(PHOTO_BYTES)
    expect(unpacked.hasPharmacyRecords).toBe(false)
  })

  it('refuses a tampered container before returning any bytes', async () => {
    const state = {
      ...createEmptyClinicState(() => 'clinic-1'),
      clinic: { ...createEmptyClinicState(() => 'clinic-1').clinic, name: 'Baan Sathorn' },
      attachments: [attachment],
    }
    const packed = await packBackupContainer(memoryFingerprintPort, {
      state,
      appVersion: '0.6.4',
      photos: { loadPhotoBytes: async () => PHOTO_BYTES },
    })
    const tampered = packed.archive.slice()
    // Flip a byte in the last stored photo payload region: the manifest
    // hash check inside unpack must refuse the whole container.
    tampered[tampered.length - 20] ^= 0xff
    await expect(unpackBackupContainer(memoryFingerprintPort, tampered, '0.6.4')).rejects.toThrow()
  })
})
