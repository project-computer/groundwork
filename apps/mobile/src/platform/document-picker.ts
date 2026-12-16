import * as DocumentPicker from 'expo-document-picker'
import * as FileSystem from 'expo-file-system/legacy'
import type { DocumentPickerPort } from '../store/import-tools'
import { base64ToBytes } from './base64'

// MIME filter is convenience only; content is sniffed later.
export const expoDocumentPicker: DocumentPickerPort = {
  pickDocument: async () => {
    const result = await DocumentPicker.getDocumentAsync({
      type: ['text/csv', 'text/comma-separated-values', 'application/json'],
      copyToCacheDirectory: true,
    })
    if (result.canceled || !result.assets?.length) return null
    const asset = result.assets[0]
    const base64 = await FileSystem.readAsStringAsync(asset.uri, { encoding: FileSystem.EncodingType.Base64 })
    return { name: asset.name, bytes: base64ToBytes(base64) }
  },
}
