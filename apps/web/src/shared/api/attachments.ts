import type { Attachment } from '@/shared/domain/types'
import { deletePhoto, downscaleImage, putPhoto } from './photos'

interface CreateAttachmentInput {
  file: File
  kind: Attachment['kind']
  caption: string
  patientId: string
  visitId?: string
  /** Photos are downscaled before storage; documents keep their original bytes. */
  downscale: boolean
}

/**
 * Stores an attachment's bytes and builds the row that the reducer commits.
 * Photos (when `downscale` is set) are resized before storage; documents keep
 * their original bytes.
 */
export const createAttachment = async ({ file, kind, caption, patientId, visitId, downscale }: CreateAttachmentInput): Promise<Attachment> => {
  const blob = downscale ? await downscaleImage(file) : file
  const id = crypto.randomUUID()
  const stored = await putPhoto(id, blob)
  return {
    id,
    patientId,
    visitId: visitId || undefined,
    kind,
    caption,
    mime: stored.mime,
    bytes: stored.bytes,
    storage: stored.storage,
    storageKey: stored.storageKey,
    contentHash: stored.contentHash,
    uploadStatus: 'pending',
    createdAt: new Date().toISOString(),
  }
}

type AttachmentAddVerdict = { accepted: true; rejection?: undefined } | { accepted: false; rejection: { message: string } }
type AttachmentAddDispatch = (action: { type: 'attachmentAdd'; attachment: Attachment }) => AttachmentAddVerdict
type AttachmentAddOutcome = { accepted: true } | { accepted: false; message: string; cleanup: Promise<void> }

/**
 * Commits the attachment through the reducer's single-pass verdict. A refusal
 * (duplicate content, gone patient) deletes the just-stored bytes again so no
 * orphan blob is left behind (BUG-16); callers may await `cleanup` when their
 * own flow is sequential.
 */
export const addAttachment = (dispatch: AttachmentAddDispatch, attachment: Attachment): AttachmentAddOutcome => {
  const verdict = dispatch({ type: 'attachmentAdd', attachment })
  if (verdict.accepted) return { accepted: true }
  return { accepted: false, message: verdict.rejection.message, cleanup: deletePhoto(attachment) }
}
