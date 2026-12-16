import { webcrypto } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { unzipSync, zipSync } from 'fflate'
import { packBackupContainer } from '@groundwork/clinic-core/backup'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fingerprintPort } from '@/shared/lib/hash'
import { createEmptyPharmacyState, type PharmacyState } from '@/shared/domain/pharmacy-document'
import { createEmptyClinicState, type Attachment, type ClinicState } from '@/shared/domain/types'

/**
 * The browser backup shim (docs/BACKEND.md B1.1): the container itself —
 * pack, manifest, verify-before-replace — moved to
 * `@groundwork/clinic-core/backup` in the Phase 1 extraction (issue #110)
 * and its suite runs there. What stays here is the desktop binding: the
 * download DOM, IndexedDB photo bytes through this adapter, the web
 * attachment filter, the committed v1 fixture restore, and the Tauri
 * snapshot/database commands. A parity test pins shim output to core
 * output for the same fixture document. IndexedDB itself is the browser
 * boundary, so the photo-bytes seam is mocked; the rest is real code.
 */

const photoBytes = new Map<string, Uint8Array>()

vi.mock('@/shared/api/photos', () => ({
  loadPhotoBlob: async (attachment: Attachment) => {
    const bytes = photoBytes.get(attachment.id)
    return bytes ? new Blob([bytes as BlobPart], { type: attachment.mime }) : null
  },
  putPhotoBytes: async (id: string, blob: Blob) => {
    photoBytes.set(id, new Uint8Array(await blob.arrayBuffer()))
    return true
  },
  prunePhotos: async () => undefined,
}))

if (!globalThis.crypto?.subtle) vi.stubGlobal('crypto', webcrypto)

// Imported after the mock is registered.
const { createBackup, databaseStatus, inspectSnapshot, listSnapshots, missingAttachmentFiles, restoreBackup, restoreSnapshot } = await import('../backup')

const PHOTO_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4])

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
  ...createEmptyClinicState(),
  clinic: { ...createEmptyClinicState().clinic, name: 'Baan Sathorn', setupComplete: true },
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

/** Runs createBackup and captures the ZIP it would download. */
const packBackup = async (state: ClinicState, pharmacy?: PharmacyState | null): Promise<File> => {
  let captured: Blob | null = null
  vi.spyOn(URL, 'createObjectURL').mockImplementation((blob: Blob | MediaSource) => {
    captured = blob as Blob
    return 'blob:test'
  })
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined)
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
  await createBackup(state, pharmacy)
  expect(captured).not.toBeNull()
  const bytes = await captured!.arrayBuffer()
  return new File([bytes], 'vetcare-backup.zip', { type: 'application/zip' })
}

beforeEach(() => {
  vi.restoreAllMocks()
  photoBytes.clear()
  photoBytes.set('att-1', PHOTO_BYTES)
})

describe('browser backup adapter', () => {
  it('round-trips the document and its photo bytes', async () => {
    const file = await packBackup(document())
    const outcome = await restoreBackup({ platform: 'web', file })
    expect(outcome.manifest.format).toBe('vetcare-backup')
    expect(outcome.manifest.counts.attachments).toBe(1)
    expect(outcome.manifest.entries.map((entry) => entry.name)).toEqual(['photos/att-1.jpg'])
    expect(outcome.state.clinic.name).toBe('Baan Sathorn')
    expect(outcome.state.attachments[0].storage).toBe('local-idb')
    expect(photoBytes.get('att-1')).toEqual(PHOTO_BYTES)
  })

  it('round-trips both documents: the backup carries the pharmacy document (v2)', async () => {
    const file = await packBackup(document(), pharmacyDocument())
    const packed = unzipSync(new Uint8Array(await file.arrayBuffer()))
    expect(Object.keys(packed)).toContain('pharmacy.json')

    const outcome = await restoreBackup({ platform: 'web', file })
    expect(outcome.manifest.version).toBe(2)
    expect(outcome.manifest.pharmacy?.id).toBe('ph-1')
    expect(outcome.manifest.pharmacyCounts?.products).toBe(1)
    expect(outcome.manifest.pharmacyCounts?.sales).toBe(1)
    expect(outcome.manifest.pharmacySha256).toMatch(/^[0-9a-f]{64}$/)
    expect(outcome.hasPharmacyRecords).toBe(true)
    expect(outcome.pharmacyState?.products[0].sku).toBe('AMX-250')
    expect(outcome.pharmacyState?.sales[0].number).toBe('SL-2026-0001')
    expect(outcome.pharmacyState?.stockMovements).toHaveLength(1)
    expect(outcome.state.clinic.name).toBe('Baan Sathorn')
    expect(photoBytes.get('att-1')).toEqual(PHOTO_BYTES)
  })

  it('restores the committed clinic-only (v1) fixture and leaves the pharmacy untouched', async () => {
    // contracts/fixtures/clinic-only-backup.zip is the pre-pharmacy
    // container the Rust tests read too: clinic document + one photo,
    // no pharmacy entry, format version 1. A backup produced before
    // the core extraction still restores through the shim.
    const fixture = new Uint8Array(readFileSync(resolve(process.cwd(), '../../contracts/fixtures/clinic-only-backup.zip')))
    const file = new File([fixture as BlobPart], 'clinic-only-backup.zip', { type: 'application/zip' })
    const outcome = await restoreBackup({ platform: 'web', file })
    expect(outcome.manifest.version).toBe(1)
    expect(outcome.manifest.pharmacySha256).toBeUndefined()
    expect(outcome.manifest.pharmacyCounts).toBeUndefined()
    // No pharmacy document rides back, so the store never dispatches a
    // pharmacy restore: the current pharmacy document stays untouched.
    expect(outcome.hasPharmacyRecords).toBe(false)
    expect(outcome.pharmacyState).toBeNull()
    expect(outcome.state.clinic.name).toBe('Baan Sathorn Animal Clinic')
    expect(outcome.state.patients[0].mrn).toBe('PT-2026-0001')
    expect(outcome.state.attachments).toHaveLength(1)
    expect(photoBytes.get('att-1')).toEqual(PHOTO_BYTES)
  })

  it('refuses a tampered pharmacy document and writes nothing', async () => {
    const file = await packBackup(document(), pharmacyDocument())
    const entries = unzipSync(new Uint8Array(await file.arrayBuffer()))
    entries['pharmacy.json'][0] ^= 0xff
    const tampered = new File([zipSync(entries) as BlobPart], 'x.zip', { type: 'application/zip' })
    // A sentinel the restore would overwrite if it wrote anything before
    // verifying the pharmacy document.
    const sentinel = new Uint8Array([9, 9, 9])
    photoBytes.set('att-1', sentinel)
    await expect(restoreBackup({ platform: 'web', file: tampered })).rejects.toThrow(/pharmacy records failed their integrity check/)
    expect(photoBytes.get('att-1')).toEqual(sentinel)
  })

  it('produces exactly the core container for the same fixture document (parity)', async () => {
    const state = document()
    const pharmacy = pharmacyDocument()
    const file = await packBackup(state, pharmacy)
    const shimEntries = unzipSync(new Uint8Array(await file.arrayBuffer()))
    const shimManifest = JSON.parse(new TextDecoder().decode(shimEntries['manifest.json']))

    const core = await packBackupContainer(fingerprintPort, {
      state,
      pharmacy,
      appVersion: shimManifest.appVersion,
      createdAt: shimManifest.createdAt,
      photos: { loadPhotoBytes: async (att) => photoBytes.get(att.id) ?? null },
    })
    const coreEntries = unzipSync(core.archive)

    expect(Object.keys(coreEntries).toSorted()).toEqual(Object.keys(shimEntries).toSorted())
    for (const name of Object.keys(shimEntries)) {
      expect(coreEntries[name]).toEqual(shimEntries[name])
    }
    expect(core.manifest).toEqual(shimManifest)
  })

  it('leaves non-local attachments out of a web backup entirely (not even missing)', async () => {
    const cloud = { ...attachment('att-cloud'), storage: 'cloud' as const }
    const file = await packBackup({ ...document(), attachments: [attachment('att-1'), cloud] })
    const outcome = await restoreBackup({ platform: 'web', file })
    expect(outcome.manifest.entries.map((entry) => entry.name)).toEqual(['photos/att-1.jpg'])
    expect(outcome.manifest.missing).toEqual([])
  })

  it('database health and missing files come from the shell under Tauri, browser answers otherwise', async () => {
    const host = window as unknown as Record<string, unknown>
    // Browser: no Tauri internals — the panel shows neither line.
    await expect(databaseStatus()).resolves.toBeNull()
    await expect(missingAttachmentFiles()).resolves.toEqual([])

    // Tauri: the shell commands answer; values pass through mapped.
    host.__TAURI_INTERNALS__ = {}
    host.__TAURI__ = {
      core: {
        invoke: async (command: string) =>
          command === 'database_status_command' ? { ok: true, recoveredFrom: 'clinic.db.broken-1' } : ['att-1.jpg', 'att-2.png'],
      },
    }
    try {
      await expect(databaseStatus()).resolves.toEqual({ ok: true, recoveredFrom: 'clinic.db.broken-1' })
      await expect(missingAttachmentFiles()).resolves.toEqual(['att-1.jpg', 'att-2.png'])

      // A failing bridge hides both lines instead of breaking Settings.
      host.__TAURI__ = {
        core: {
          invoke: async () => {
            throw new Error('bridge down')
          },
        },
      }
      await expect(databaseStatus()).resolves.toBeNull()
      await expect(missingAttachmentFiles()).resolves.toEqual([])
    } finally {
      delete host.__TAURI_INTERNALS__
      delete host.__TAURI__
    }
  })

  it('snapshots list, inspect and restore go through the shell under Tauri (DW2)', async () => {
    const host = window as unknown as Record<string, unknown>
    const manifest = { format: 'vetcare-backup', version: 1, createdAt: '2026-12-10T09:00:00.000Z', appVersion: '0.6.4', clinic: { id: 'c-1', name: 'Baan Sathorn' }, counts: { patients: 1 }, documentSha256: 'aa', entries: [], missing: [] }
    const summary = { file: 'vetcare-snapshot-2026-12-10.zip', path: '/data/snapshots/vetcare-snapshot-2026-12-10.zip', manifest }
    const calls: Array<[string, unknown]> = []
    host.__TAURI_INTERNALS__ = {}
    host.__TAURI__ = {
      core: {
        invoke: async (command: string, args?: Record<string, unknown>) => {
          calls.push([command, args])
          if (command === 'snapshots_list_command') return [summary]
          if (command === 'backup_inspect_command') return manifest
          if (command === 'backup_restore_command') return { manifest, document: JSON.parse(JSON.stringify(document())), rollbackPath: '/data/rollback.zip' }
          throw new Error(`unexpected ${command}`)
        },
      },
    }
    try {
      await expect(listSnapshots()).resolves.toEqual([summary])
      await expect(inspectSnapshot(summary)).resolves.toEqual(manifest)
      const outcome = await restoreSnapshot(summary)
      expect(outcome.manifest).toEqual(manifest)
      expect(outcome.state.clinic.name).toBe('Baan Sathorn')
      expect(outcome.hasPharmacyRecords).toBe(false)
      expect(outcome.pharmacyState).toBeNull()
      expect(outcome.rollbackPath).toBe('/data/rollback.zip')
      expect(calls).toEqual([
        ['snapshots_list_command', undefined],
        ['backup_inspect_command', { path: summary.path }],
        ['backup_restore_command', { path: summary.path }],
      ])
    } finally {
      delete host.__TAURI_INTERNALS__
      delete host.__TAURI__
    }
    // Browser: no snapshots exist, and inspect/restore refuse honestly.
    await expect(listSnapshots()).resolves.toEqual([])
    await expect(inspectSnapshot(summary)).rejects.toThrow(/desktop app/)
    await expect(restoreSnapshot(summary)).rejects.toThrow(/desktop app/)
  })
  it('a new (v2) snapshot restores the pharmacy document too (DW5)', async () => {
    const host = window as unknown as Record<string, unknown>
    const pharmacy = pharmacyDocument()
    const manifest = {
      format: 'vetcare-backup',
      version: 2,
      createdAt: '2026-12-10T09:00:00.000Z',
      appVersion: '0.6.4',
      clinic: { id: 'c-1', name: 'Baan Sathorn' },
      counts: { patients: 1 },
      pharmacy: { id: 'ph-1', name: 'Baan Sathorn Pharmacy' },
      pharmacyCounts: { products: 1, sales: 1 },
      documentSha256: 'aa',
      pharmacySha256: 'bb',
      entries: [],
      missing: [],
    }
    const summary = { file: 'snapshot-2026-12-10.zip', path: '/data/snapshots/snapshot-2026-12-10.zip', manifest }
    host.__TAURI_INTERNALS__ = {}
    host.__TAURI__ = {
      core: {
        invoke: async (command: string) => {
          if (command === 'snapshots_list_command') return [summary]
          if (command === 'backup_inspect_command') return manifest
          if (command === 'backup_restore_command')
            return {
              manifest,
              document: JSON.parse(JSON.stringify(document())),
              pharmacyDocument: JSON.parse(JSON.stringify(pharmacy)),
              hasPharmacyRecords: true,
              rollbackPath: '/data/rollback.zip',
            }
          throw new Error(`unexpected ${command}`)
        },
      },
    }
    try {
      const listed = await listSnapshots()
      expect(listed).toEqual([summary])
      expect(listed[0].manifest.pharmacyCounts?.products).toBe(1)
      expect(listed[0].manifest.pharmacyCounts?.sales).toBe(1)
      await expect(inspectSnapshot(summary)).resolves.toEqual(manifest)
      const outcome = await restoreSnapshot(summary)
      expect(outcome.hasPharmacyRecords).toBe(true)
      expect(outcome.pharmacyState?.products[0].sku).toBe('AMX-250')
      expect(outcome.pharmacyState?.sales[0].number).toBe('SL-2026-0001')
      expect(outcome.state.clinic.name).toBe('Baan Sathorn')
    } finally {
      delete host.__TAURI_INTERNALS__
      delete host.__TAURI__
    }
  })

})
