import * as DocumentPicker from 'expo-document-picker'
import * as FileSystem from 'expo-file-system/legacy'
import * as Sharing from 'expo-sharing'
import type { BackupFilePort } from '../store/mobile-store'
import { base64ToBytes, bytesToBase64 } from './base64'

/** BackupFilePort on device (ADR-0047); only moves bytes — the store verifies before replacing. */

const writeBackupFile = async (bytes: Uint8Array, fileName: string): Promise<string> => {
  const base = FileSystem.cacheDirectory ?? FileSystem.documentDirectory ?? ''
  const uri = `${base}${fileName}`
  await FileSystem.writeAsStringAsync(uri, bytesToBase64(bytes), { encoding: FileSystem.EncodingType.Base64 })
  return uri
}

const snapshotsDir = (): string => `${FileSystem.documentDirectory ?? ''}snapshots/`

let dirReady: Promise<void> | null = null
const ensureDir = (): Promise<void> => {
  dirReady ??= (async () => {
    const info = await FileSystem.getInfoAsync(snapshotsDir())
    if (!info.exists) await FileSystem.makeDirectoryAsync(snapshotsDir(), { intermediates: true })
  })()
  return dirReady
}

export const expoBackupFiles: BackupFilePort = {
  shareBackupFile: async (bytes, fileName) => {
    if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this device.')
    const uri = await writeBackupFile(bytes, fileName)
    await Sharing.shareAsync(uri, { mimeType: 'application/zip', dialogTitle: fileName })
    return fileName
  },
  pickBackupFile: async () => {
    const picked = await DocumentPicker.getDocumentAsync({ type: 'application/zip', copyToCacheDirectory: true })
    if (picked.canceled || picked.assets.length === 0) return null
    const uri = picked.assets[0].uri
    const base64 = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 })
    return base64ToBytes(base64)
  },
  writeSnapshotFile: async (bytes, fileName) => {
    await ensureDir()
    await FileSystem.writeAsStringAsync(`${snapshotsDir()}${fileName}`, bytesToBase64(bytes), {
      encoding: FileSystem.EncodingType.Base64,
    })
  },
  listSnapshotFiles: async () => {
    await ensureDir()
    return FileSystem.readDirectoryAsync(snapshotsDir())
  },
  readSnapshotFile: async (fileName) => {
    const uri = `${snapshotsDir()}${fileName}`
    if (!(await FileSystem.getInfoAsync(uri)).exists) return null
    return base64ToBytes(await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 }))
  },
  deleteSnapshotFile: async (fileName) => {
    await FileSystem.deleteAsync(`${snapshotsDir()}${fileName}`, { idempotent: true })
  },
}
