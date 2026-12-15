import { describe, expect, it, vi } from 'vitest'
import 'fake-indexeddb/auto'

import { loadPhotoUrl, putPhoto } from '../photos'
import type { Attachment } from '@/shared/domain/types'

/**
 * The desktop (Tauri) photo adapter (ADR-0036): bytes go to the Rust
 * file store as a data URL and come back as one; the browser build
 * keeps its IndexedDB path. The Tauri bridge is the process boundary,
 * so it is the only thing stubbed here.
 */

const installTauriStub = (invoke: ReturnType<typeof vi.fn>) => {
  const target = window as unknown as Record<string, unknown>
  target.__TAURI_INTERNALS__ = {}
  target.__TAURI__ = { core: { invoke } }
  return () => {
    delete target.__TAURI_INTERNALS__
    delete target.__TAURI__
  }
}

const attachment = (overrides: Partial<Attachment> = {}): Attachment =>
  ({
    id: 'att-1',
    patientId: 'p-1',
    visitId: 'v-1',
    kind: 'photo',
    caption: '',
    mime: 'image/jpeg',
    bytes: 4,
    storage: 'local-file',
    storageKey: 'att-1.jpg',
    contentHash: '',
    createdAt: '2026-12-14T00:00:00Z',
    ...overrides,
  }) as Attachment

describe('putPhoto (Tauri adapter)', () => {
  it('stores bytes through photo_save_command and returns the file key', async () => {
    const invoke = vi.fn(async (command: string) => (command === 'photo_save_command' ? 'att-1.jpg' : undefined))
    const uninstall = installTauriStub(invoke)
    try {
      const stored = await putPhoto('att-1', new Blob(['data'], { type: 'image/jpeg' }))
      expect(stored.storage).toBe('local-file')
      expect(stored.storageKey).toBe('att-1.jpg')
      expect(invoke).toHaveBeenCalledWith('photo_save_command', {
        id: 'att-1',
        dataUrl: expect.stringMatching(/^data:image\/jpeg;base64,/),
      })
    } finally {
      uninstall()
    }
  })
})

describe('loadPhotoUrl (Tauri adapter)', () => {
  it('returns the data URL from photo_load_command by storage key', async () => {
    const invoke = vi.fn(async (command: string) => (command === 'photo_load_command' ? 'data:image/jpeg;base64,AAAA' : undefined))
    const uninstall = installTauriStub(invoke)
    try {
      await expect(loadPhotoUrl(attachment())).resolves.toBe('data:image/jpeg;base64,AAAA')
      expect(invoke).toHaveBeenCalledWith('photo_load_command', { key: 'att-1.jpg' })
    } finally {
      uninstall()
    }
  })

  it('finds a restored attachment by id + extension when no key is stored', async () => {
    const invoke = vi.fn(async (command: string, args?: { key?: string }) => {
      if (command !== 'photo_load_command') return undefined
      if (args?.key === 'att-1.jpg') return 'data:image/jpeg;base64,AAAA'
      throw new Error('missing')
    })
    const uninstall = installTauriStub(invoke)
    try {
      await expect(loadPhotoUrl(attachment({ storageKey: undefined }))).resolves.toBe('data:image/jpeg;base64,AAAA')
    } finally {
      uninstall()
    }
  })
})
