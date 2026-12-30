import * as FileSystem from 'expo-file-system/legacy'
import { clearSession, getSessionApi, isAuthError } from '../auth'
import {
  listMedia,
  updateMedia,
  type MediaQueueRow,
} from '../storage/database'

/**
 * One attachment, one id, any number of retries: presign -> PUT -> confirm.
 * The file stays on disk until the server confirms it, so a dropped Wi-Fi
 * connection never loses the capture.
 */
export const uploadMedia = async (
  row: MediaQueueRow,
): Promise<MediaQueueRow | null> => {
  await updateMedia(row.attachment_id, {
    status: 'uploading',
    lastError: null,
  })
  try {
    const api = await getSessionApi()
    const presign = await api.presignMedia({
      attachment_id: row.attachment_id,
      visit_id: row.visit_id,
      patient_id: row.patient_id,
      mime_type: row.mime_type,
      byte_size: row.byte_size,
      caption: row.caption,
      category: 'general',
    })
    const response = await FileSystem.uploadAsync(
      presign.upload_url,
      row.file_uri,
      {
        httpMethod: 'PUT',
        uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
        headers: { 'content-type': row.mime_type },
      },
    )
    if (response.status < 200 || response.status >= 300) {
      throw new Error(`Upload failed (${response.status})`)
    }
    await api.confirmMedia({ attachment_id: row.attachment_id })
    return updateMedia(row.attachment_id, {
      status: 'uploaded',
      lastError: null,
    })
  } catch (error) {
    if (isAuthError(error)) await clearSession()
    const message = error instanceof Error ? error.message : String(error)
    return updateMedia(row.attachment_id, {
      status: 'failed',
      lastError: message,
      incrementAttempts: true,
    })
  }
}

/** Drains pending and failed rows; safe to call from a screen or background task. */
export const uploadPending = async (): Promise<void> => {
  const rows = await listMedia()
  for (const row of rows) {
    if (row.status === 'pending' || row.status === 'failed') {
      await uploadMedia(row)
    }
  }
}
