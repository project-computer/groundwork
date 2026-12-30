import { useClinic } from '@/app/store/store'
import { addAttachment, createAttachment } from '@/shared/api/attachments'
import { deletePhoto, PhotoError } from '@/shared/api/photos'
import { noteImageToken } from '@/shared/lib/note-images'

export interface PasteImagesResult {
  /** Markdown-style references to insert into the note, one per image. */
  tokens: string[]
  /** Message from the photo pipeline or reducer when an image was refused. */
  error?: string
}

/** Image files present on a clipboard paste (screenshots arrive as PNG blobs). */
export const clipboardImageFiles = (clipboard: DataTransfer | null): File[] => {
  if (!clipboard) return []
  const files: File[] = []
  for (const item of Array.from(clipboard.items ?? [])) {
    if (item.kind === 'file' && item.type.startsWith('image/')) {
      const file = item.getAsFile()
      if (file) files.push(file)
    }
  }
  if (files.length === 0) {
    for (const file of Array.from(clipboard.files ?? [])) {
      if (file.type.startsWith('image/')) files.push(file)
    }
  }
  return files
}

/**
 * Pastes clipboard images into a visit note: each image is downscaled and
 * stored through the same photo pipeline as the Documents & photos panel,
 * added as a visit-linked photo attachment (so it uploads and syncs with the
 * record), and returned as `![caption](attachment:<id>)` tokens to place at
 * the caret. The exact same image pasted twice reuses the existing attachment
 * instead of storing duplicate bytes.
 */
export const usePastedImages = (patientId: string, visitId: string) => {
  const { data, dispatch } = useClinic()

  return async (files: File[], caption: string): Promise<PasteImagesResult> => {
    const tokens: string[] = []
    for (const file of files) {
      try {
        // oxlint-disable-next-line no-await-in-loop -- sequential so the reducer sees each attachment before the next
        const candidate = await createAttachment({ file, kind: 'photo', caption, patientId, visitId, downscale: true })
        const existing = data.attachments.find(
          (attachment) => attachment.patientId === patientId && attachment.contentHash && attachment.contentHash === candidate.contentHash,
        )
        if (existing) {
          // oxlint-disable-next-line no-await-in-loop -- remove the duplicate bytes we just wrote
          await deletePhoto(candidate)
          tokens.push(noteImageToken(existing.id, caption))
          continue
        }
        // Same single-pass verdict as the attachment dialog (BUG-16): a
        // refused attachment never leaves orphan bytes behind.
        const outcome = addAttachment(dispatch, candidate)
        if (!outcome.accepted) {
          // oxlint-disable-next-line no-await-in-loop
          await outcome.cleanup
          return { tokens, error: outcome.message }
        }
        tokens.push(noteImageToken(candidate.id, caption))
      } catch (error) {
        if (error instanceof PhotoError) return { tokens, error: error.message }
        console.error('failed to attach a pasted image', error)
        return { tokens }
      }
    }
    return { tokens }
  }
}
