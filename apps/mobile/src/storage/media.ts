import * as FileSystem from 'expo-file-system/legacy'

const pendingDirectory = `${FileSystem.documentDirectory ?? ''}pending_media/`

/** Copies captured media into app-owned storage before any network call. */
export const persistMediaFile = async (
  sourceUri: string,
  attachmentId: string,
  extension: string,
): Promise<string> => {
  await FileSystem.makeDirectoryAsync(pendingDirectory, {
    intermediates: true,
  }).catch(() => undefined)
  const target = `${pendingDirectory}${attachmentId}.${extension}`
  await FileSystem.copyAsync({ from: sourceUri, to: target })
  return target
}

export const deleteMediaFile = async (uri: string): Promise<void> => {
  await FileSystem.deleteAsync(uri, { idempotent: true })
}

export const fileSize = async (uri: string): Promise<number> => {
  const info = await FileSystem.getInfoAsync(uri)
  return info.exists && !info.isDirectory ? info.size : 0
}

export const extensionForMime = (mimeType: string): string => {
  switch (mimeType) {
    case 'image/webp':
      return 'webp'
    case 'image/png':
      return 'png'
    case 'audio/m4a':
    case 'audio/mp4':
      return 'm4a'
    case 'audio/wav':
      return 'wav'
    default:
      return 'jpg'
  }
}
