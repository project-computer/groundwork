import { extensionForMime, type PersistencePort, type PhotoStorePort, type ReducerPorts, type TokenStorePort } from '@groundwork/clinic-core'
import type { DocumentPickerPort, PickedDocument } from '../store/import-tools'
import type { BackupFilePort, HapticsPort } from '../store/mobile-store'
import { mobileFingerprintPort, sha256Hex } from './sha256'

/**
 * In-memory port implementations: the Jest/unit layer for mobile (Phase 2,
 * roadmap T2.3 "in-memory fallback for CI") and the wiring tests use these;
 * the device uses the Expo adapters (sqlite.ts, secure-store.ts, files.ts).
 */

/** In-memory whole-document persistence with a test-visible snapshot. */
export const createMemoryPersistence = <T,>(initial: T | null = null): PersistencePort<T> & { snapshot: () => T | null } => {
  let stored = initial
  return {
    load: async () => stored,
    save: async (document) => {
      stored = document
    },
    snapshot: () => stored,
  }
}

export const createMemoryTokenStore = (): TokenStorePort & { snapshot: () => Record<string, string> } => {
  const values = new Map<string, string>()
  return {
    getToken: async (key) => values.get(key) ?? null,
    setToken: async (key, value) => {
      values.set(key, value)
    },
    deleteToken: async (key) => {
      values.delete(key)
    },
    snapshot: () => Object.fromEntries(values),
  }
}

export const createMemoryPhotoStore = (): PhotoStorePort => {
  const bytesByKey = new Map<string, Uint8Array>()
  return {
    putPhoto: async (bytes, mime) => {
      const contentHash = sha256Hex(bytes)
      const storageKey = `memory://${contentHash}.${extensionForMime(mime)}`
      bytesByKey.set(storageKey, bytes)
      return { storageKey, contentHash, size: bytes.length }
    },
    loadPhoto: async (storageKey) => bytesByKey.get(storageKey) ?? null,
    deletePhoto: async (storageKey) => {
      bytesByKey.delete(storageKey)
    },
  }
}

/** FingerprintPort: core FNV fingerprint for sync ids + pure-TS SHA-256. */
export const memoryFingerprintPort = mobileFingerprintPort

/** In-memory BackupFilePort for tests (no native modules). */
export const createMemoryBackupFiles = (
  picked: Uint8Array | null = null,
): BackupFilePort & {
  snapshot: () => Uint8Array | null
  setPicked: (bytes: Uint8Array | null) => void
  shares: () => number
  seedSnapshot: (fileName: string, bytes: Uint8Array) => void
  snapshotFiles: () => string[]
} => {
  let stored: Uint8Array | null = null
  let nextPick = picked
  let shareCount = 0
  const snapshots = new Map<string, Uint8Array>()
  return {
    shareBackupFile: async (bytes) => {
      stored = bytes
      shareCount += 1
      return 'vetcare-backup.zip'
    },
    pickBackupFile: async () => nextPick,
    writeSnapshotFile: async (bytes, fileName) => {
      snapshots.set(fileName, bytes)
    },
    listSnapshotFiles: async () => [...snapshots.keys()],
    readSnapshotFile: async (fileName) => snapshots.get(fileName) ?? null,
    deleteSnapshotFile: async (fileName) => {
      snapshots.delete(fileName)
    },
    snapshot: () => stored,
    setPicked: (bytes) => {
      nextPick = bytes
    },
    shares: () => shareCount,
    seedSnapshot: (fileName, bytes) => {
      snapshots.set(fileName, bytes)
    },
    snapshotFiles: () => [...snapshots.keys()].toSorted(),
  }
}

export const createMemoryDocumentPicker = (
  initial: PickedDocument | null = null,
): DocumentPickerPort & { setPicked: (picked: PickedDocument | null) => void } => {
  let picked = initial
  return {
    pickDocument: async () => picked,
    setPicked: (next) => {
      picked = next
    },
  }
}

/** In-memory HapticsPort for tests: records confirm/destructive calls. */
export const createMemoryHaptics = (): HapticsPort & { calls: string[] } => {
  const calls: string[] = []
  return {
    calls,
    confirm: () => {
      calls.push('confirm')
    },
    destructive: () => {
      calls.push('destructive')
    },
  }
}

/** Reducer ports for tests/web-export: real clock, Node/Hermes crypto ids. */
export const memoryReducerPorts: ReducerPorts = {
  clock: { now: () => new Date() },
  id: { newId: () => crypto.randomUUID() },
}
