import * as FileSystem from 'expo-file-system/legacy'
import * as Sharing from 'expo-sharing'

/** Writes a text file to the cache and opens the OS share sheet (ADR-0044:
 * native modules stay behind src/platform, never in routes or features). */
export const shareTextFile = async (fileName: string, content: string): Promise<void> => {
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this device.')
  const uri = `${FileSystem.cacheDirectory ?? ''}${fileName}`
  await FileSystem.writeAsStringAsync(uri, content)
  await Sharing.shareAsync(uri, { mimeType: 'text/plain', dialogTitle: fileName })
}
