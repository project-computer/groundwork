import { uploadToPresignedUrl } from '@vetcare/api-client'
import type { Attachment } from '@/shared/domain/types'
import { loadPhotoBlob, loadPhotoUrl } from './photos'
import { createClinicApi, loadSyncConfig, runWithTimeout } from './sync'

/**
 * Attachment bytes travel through the object-store seam: presign -> direct
 * PUT to R2/S3 -> confirm (the API HEADs the object and records the verified
 * size). Metadata only becomes visible to other devices after confirm.
 */

export interface UploadResult {
  ok: boolean
  bytes?: number
  message?: string
}

const statusOf = (error: unknown): number | undefined =>
  typeof error === 'object' && error !== null && 'status' in error && typeof (error as { status: unknown }).status === 'number'
    ? (error as { status: number }).status
    : undefined

export const uploadAttachment = async (attachment: Attachment): Promise<UploadResult> => {
  const config = loadSyncConfig()
  if (!config) return { ok: false, message: 'Sync is not configured.' }
  const blob = await loadPhotoBlob(attachment)
  if (!blob) return { ok: false, message: 'The file bytes are not on this device.' }
  const client = createClinicApi(config)
  const mime = attachment.mime || blob.type || 'application/octet-stream'
  try {
    let uploadUrl: string
    try {
      const presign = await runWithTimeout(() =>
        client.presignMedia({
          attachment_id: attachment.id,
          patient_id: attachment.patientId,
          ...(attachment.visitId ? { visit_id: attachment.visitId } : {}),
          mime_type: mime,
          byte_size: blob.size,
          caption: attachment.caption,
          category: attachment.kind === 'photo' ? 'photo' : 'document',
          ...(attachment.contentHash ? { content_hash: attachment.contentHash } : {}),
        }),
      )
      uploadUrl = presign.upload_url
    } catch (error) {
      // A retried upload whose confirm response was lost is already uploaded.
      if (statusOf(error) === 409) {
        const confirmed = await runWithTimeout(() => client.confirmMedia({ attachment_id: attachment.id }))
        return { ok: true, bytes: confirmed.byte_size ?? blob.size }
      }
      throw error
    }
    await runWithTimeout(() => uploadToPresignedUrl(uploadUrl, blob, mime))
    const confirmed = await runWithTimeout(() => client.confirmMedia({ attachment_id: attachment.id }))
    return { ok: true, bytes: confirmed.byte_size ?? blob.size }
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : 'Upload failed' }
  }
}

/** Local bytes first; a synced attachment falls back to a presigned R2 URL. */
export const loadAttachmentUrl = async (attachment: Attachment): Promise<string | null> => {
  if (attachment.storage === 'local-idb' || attachment.storage === 'local-file') {
    const local = await loadPhotoUrl(attachment)
    if (local) return local
  }
  if (!attachment.uploadStatus || attachment.uploadStatus === 'pending' || attachment.uploadStatus === 'failed') return null
  const config = loadSyncConfig()
  if (!config) return null
  try {
    const response = await runWithTimeout(() => createClinicApi(config).mediaUrl(attachment.id))
    return response.url
  } catch {
    return null
  }
}
