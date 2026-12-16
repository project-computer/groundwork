import { unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  BackupError,
  inspectBackupContainer,
  packBackupContainer,
  unpackBackupContainer,
  type BackupPhotoSource,
} from '../backup'
import { createEmptyPharmacyState, type PharmacyState } from '../domain/pharmacy-document'
import { createEmptyClinicState, type Attachment, type ClinicState } from '../domain/types'
import type { FingerprintPort } from '../ports'

/**
 * The backup container (docs/BACKEND.md B1.1), moved here from the desktop
 * adapter in the Phase 1 extraction (issue #110): pack the documents and
 * photo bytes into the shared ZIP, then verify and unpack it. The desktop
 * packs and unpacks the same schema in Rust, and a committed clinic-only
 * (v1) fixture pins the pre-pharmacy format — that fixture restore runs
 * in the desktop shim suite, which also reads files. Hashing goes through
 * the injected `FingerprintPort` (here: the runtime's WebCrypto).
 */

const fingerprint: FingerprintPort = {
  fingerprint: () => '',
  sha256Hex: async (bytes) => {
    const digest = await crypto.subtle.digest('SHA-256', bytes.slice())
    return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
  },
}

const PHOTO_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4])
const APP_VERSION = '0.6.4'
const CREATED_AT = '2026-12-10T09:00:00.000Z'

const attachment = (id: string): Attachment => ({
  id,
  patientId: 'p-1',
  kind: 'photo',
  caption: 'wound',
  mime: 'image/jpeg',
  bytes: PHOTO_BYTES.length,
  storage: 'local-idb',
  contentHash: 'aa',
  createdAt: '2026-12-07T09:00:00.000Z',
})

const document = (): ClinicState => ({
  ...createEmptyClinicState(() => 'clinic-1'),
  clinic: { ...createEmptyClinicState(() => 'clinic-1').clinic, name: 'Baan Sathorn', setupComplete: true },
  attachments: [attachment('att-1')],
})

const pharmacyDocument = (): PharmacyState => ({
  ...createEmptyPharmacyState(),
  pharmacy: { ...createEmptyPharmacyState().pharmacy, id: 'ph-1', name: 'Baan Sathorn Pharmacy', setupComplete: true },
  products: [
    {
      id: 'prod-1',
      name: 'Amoxicillin',
      sku: 'AMX-250',
      category: 'medicine',
      type: 'medicine',
      regulatory: 'veterinary_medicine',
      unit: 'tablet',
      purchasePriceMinor: 500,
      sellingPriceMinor: 900,
      trackBatches: true,
      trackExpiry: true,
      minimumStock: 5,
      version: 1,
    },
  ],
  batches: [{ id: 'batch-1', productId: 'prod-1', batchNumber: 'L1', receivedAt: '2026-12-07T09:00:00.000Z', unitCostMinor: 500, version: 1 }],
  stockMovements: [
    { id: 'move-1', productId: 'prod-1', batchId: 'batch-1', type: 'purchase_received', quantityDelta: 10, occurredAt: '2026-12-07T09:00:00.000Z', sourceType: 'purchase', sourceId: 'pur-1', version: 1 },
  ],
  sales: [
    {
      id: 'sale-1',
      number: 'SL-2026-0001',
      kind: 'retail',
      lines: [],
      discountMinor: 0,
      totalMinor: 900,
      status: 'paid',
      payments: [{ id: 'pay-1', method: 'cash', amountMinor: 900, paidAt: '2026-12-07T09:00:00.000Z', status: 'confirmed' }],
      createdAt: '2026-12-07T09:00:00.000Z',
      version: 1,
    },
  ],
})

const photoSource = (bytesById: ReadonlyMap<string, Uint8Array>): BackupPhotoSource => ({
  loadPhotoBytes: async (att) => bytesById.get(att.id) ?? null,
})

const pack = async (state: ClinicState, pharmacy?: PharmacyState | null) =>
  packBackupContainer(fingerprint, {
    state,
    pharmacy,
    appVersion: APP_VERSION,
    createdAt: CREATED_AT,
    mtime: new Date(CREATED_AT),
    photos: photoSource(new Map([['att-1', PHOTO_BYTES]])),
  })

describe('backup container', () => {
  it('round-trips the document and its photo bytes', async () => {
    const { archive, manifest } = await pack(document())
    expect(manifest.format).toBe('vetcare-backup')
    expect(manifest.version).toBe(1)
    expect(manifest.counts.attachments).toBe(1)
    expect(manifest.entries.map((entry) => entry.name)).toEqual(['photos/att-1.jpg'])

    expect(inspectBackupContainer(archive, APP_VERSION)).toEqual(manifest)

    const unpacked = await unpackBackupContainer(fingerprint, archive, APP_VERSION)
    expect(unpacked.state.clinic.name).toBe('Baan Sathorn')
    expect(unpacked.hasPharmacyRecords).toBe(false)
    expect(unpacked.pharmacyState).toBeNull()
    expect(unpacked.photos).toHaveLength(1)
    expect(unpacked.photos[0].attachment.id).toBe('att-1')
    expect(unpacked.photos[0].bytes).toEqual(PHOTO_BYTES)
  })

  it('round-trips both documents: the backup carries the pharmacy document (v2)', async () => {
    const { archive, manifest } = await pack(document(), pharmacyDocument())
    expect(manifest.version).toBe(2)
    expect(manifest.pharmacy?.id).toBe('ph-1')
    expect(manifest.pharmacyCounts?.products).toBe(1)
    expect(manifest.pharmacyCounts?.sales).toBe(1)
    expect(manifest.pharmacySha256).toMatch(/^[0-9a-f]{64}$/)
    expect(Object.keys(unzipSync(archive))).toContain('pharmacy.json')

    const unpacked = await unpackBackupContainer(fingerprint, archive, APP_VERSION)
    expect(unpacked.hasPharmacyRecords).toBe(true)
    expect(unpacked.pharmacyState?.products[0].sku).toBe('AMX-250')
    expect(unpacked.pharmacyState?.sales[0].number).toBe('SL-2026-0001')
    expect(unpacked.pharmacyState?.stockMovements).toHaveLength(1)
    expect(unpacked.state.clinic.name).toBe('Baan Sathorn')
    expect(unpacked.photos[0].bytes).toEqual(PHOTO_BYTES)
  })

  it('is deterministic for the same inputs (byte-compatible content)', async () => {
    const first = await pack(document(), pharmacyDocument())
    const second = await pack(document(), pharmacyDocument())
    expect(second.archive).toEqual(first.archive)
    expect(second.manifest).toEqual(first.manifest)
  })

  it('refuses a tampered pharmacy document', async () => {
    const { archive } = await pack(document(), pharmacyDocument())
    const entries = unzipSync(archive)
    entries['pharmacy.json'][0] ^= 0xff
    await expect(unpackBackupContainer(fingerprint, zipSync(entries), APP_VERSION)).rejects.toThrow(
      /pharmacy records failed their integrity check/,
    )
  })

  it('refuses a truncated backup', async () => {
    const { archive } = await pack(document(), pharmacyDocument())
    const truncated = archive.slice(0, Math.floor(archive.byteLength / 2))
    await expect(unpackBackupContainer(fingerprint, truncated, APP_VERSION)).rejects.toThrow(/not a readable backup/)
    expect(() => inspectBackupContainer(truncated, APP_VERSION)).toThrow(BackupError)
  })

  it('lists attachments whose bytes are already gone instead of skipping them silently', async () => {
    const state = { ...document(), attachments: [attachment('att-gone')] }
    const { manifest } = await pack(state)
    expect(manifest.missing).toEqual(['att-gone'])
    expect(manifest.entries).toEqual([])
  })

  it('refuses a file that is not a backup', async () => {
    const junk = new TextEncoder().encode('nope')
    expect(() => inspectBackupContainer(junk, APP_VERSION)).toThrow(/not a readable backup|not a VetCare backup/)
  })

  it('refuses a backup made by a newer app version', async () => {
    const { archive } = await packBackupContainer(fingerprint, {
      state: document(),
      appVersion: '99.0.0',
      createdAt: CREATED_AT,
      photos: photoSource(new Map()),
    })
    expect(() => inspectBackupContainer(archive, APP_VERSION)).toThrow(/update VetCare first/)
  })

  it('refuses a tampered photo', async () => {
    const { archive } = await pack(document())
    // Flip one byte inside the stored photo payload, then repack so the ZIP
    // itself stays valid: the app's own hash check must be what refuses it.
    const entries = unzipSync(archive)
    entries['photos/att-1.jpg'][0] ^= 0xff
    await expect(unpackBackupContainer(fingerprint, zipSync(entries), APP_VERSION)).rejects.toThrow(/integrity check/)
  })

  it('refuses a tampered clinic document', async () => {
    const { archive } = await pack(document())
    const entries = unzipSync(archive)
    entries['document.json'][0] ^= 0xff
    await expect(unpackBackupContainer(fingerprint, zipSync(entries), APP_VERSION)).rejects.toThrow(
      /records failed their integrity check/,
    )
  })
})
