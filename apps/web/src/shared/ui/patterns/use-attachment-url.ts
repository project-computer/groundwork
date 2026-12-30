import { useEffect, useState } from 'react'
import type { Attachment } from '@/shared/domain/types'
import { loadAttachmentUrl } from '@/shared/api/media'

interface ResolvedAttachmentUrl {
  id: string
  url: string | null
}

/**
 * Loads an attachment's bytes into a displayable URL (a local object URL for
 * bytes on this device, or a short-lived presigned URL for synced photos),
 * revoking local object URLs on unmount. Shared by the Files panel and inline
 * note images so both resolve photos the same way.
 */
export const useAttachmentUrlState = (
  attachment: Attachment | undefined,
): { url: string | null; loading: boolean } => {
  const [resolved, setResolved] = useState<ResolvedAttachmentUrl | null>(null)
  useEffect(() => {
    if (!attachment) return
    let objectUrl: string | null = null
    let alive = true
    void loadAttachmentUrl(attachment).then((loaded) => {
      if (!alive) {
        if (loaded?.startsWith('blob:')) URL.revokeObjectURL(loaded)
        return
      }
      objectUrl = loaded
      setResolved({ id: attachment.id, url: loaded })
    })
    return () => {
      alive = false
      if (objectUrl?.startsWith('blob:')) URL.revokeObjectURL(objectUrl)
    }
  }, [attachment])
  if (!attachment) return { url: null, loading: false }
  const current = resolved?.id === attachment.id ? resolved.url : null
  return { url: current, loading: resolved?.id !== attachment.id }
}

export const useAttachmentUrl = (attachment: Attachment | undefined): string | null =>
  useAttachmentUrlState(attachment).url
