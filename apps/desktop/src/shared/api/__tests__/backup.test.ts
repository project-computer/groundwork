import { webcrypto } from 'node:crypto'
import { unzipSync, zipSync } from 'fflate'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createEmptyClinicState, type Attachment, type ClinicState } from '@/shared/domain/types'

/**
 * The browser backup adapter (docs/BACKEND.md B1.1): pack the document and
 * photo bytes into the shared container, then restore it. The desktop packs
 * and unpacks the same schema in Rust. IndexedDB itself is the browser
 * boundary, so the photo-bytes seam is mocked here; the container logic is
 * the real code.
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

/** Runs createBackup and captures the ZIP it would download. */
const packBackup = async (state: ClinicState): Promise<File> => {
  let captured: Blob | null = null
  vi.spyOn(URL, 'createObjectURL').mockImplementation((blob: Blob | MediaSource) => {
    captured = blob as Blob
    return 'blob:test'
  })
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined)
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
  await createBackup(state)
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

  it('lists attachments whose bytes are already gone instead of skipping them silently', async () => {
    const state = { ...document(), attachments: [attachment('att-gone')] }
    const file = await packBackup(state)
    const outcome = await restoreBackup({ platform: 'web', file })
    expect(outcome.manifest.missing).toEqual(['att-gone'])
    expect(outcome.manifest.entries).toEqual([])
  })

  it('refuses a file that is not a backup', async () => {
    const file = new File([new TextEncoder().encode('nope')], 'x.zip', { type: 'application/zip' })
    await expect(restoreBackup({ platform: 'web', file })).rejects.toThrow(/not a readable backup|not a VetCare backup/)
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

  it('refuses a tampered photo', async () => {
    const file = await packBackup(document())
    // Flip one byte inside the stored photo payload, then repack so the ZIP
    // itself stays valid: the app's own hash check must be what refuses it.
    const entries = unzipSync(new Uint8Array(await file.arrayBuffer()))
    entries['photos/att-1.jpg'][0] ^= 0xff
    const tampered = new File([zipSync(entries) as BlobPart], 'x.zip', { type: 'application/zip' })
    await expect(restoreBackup({ platform: 'web', file: tampered })).rejects.toThrow(/integrity check/)
  })
})
