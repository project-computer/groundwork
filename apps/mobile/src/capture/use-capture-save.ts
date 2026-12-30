import * as Crypto from 'expo-crypto'
import { useCallback, useState } from 'react'
import { findVisit } from '../api'
import { enqueueMedia } from '../storage/database'
import {
  extensionForMime,
  fileSize,
  persistMediaFile,
} from '../storage/media'

type CaptureSaveOptions = {
  preview: string | null
  visitId: string | undefined
  patientId: string | undefined
  mimeType: string
  caption: string
}

export const useCaptureSave = ({
  preview,
  visitId,
  patientId,
  mimeType,
  caption,
}: CaptureSaveOptions) => {
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const save = useCallback(async () => {
    if (preview === null || visitId === undefined) return
    try {
      const resolvedPatientId =
        patientId ?? (await findVisit(visitId))?.patient_id
      if (resolvedPatientId === undefined) {
        throw new Error('Could not resolve the patient for this visit.')
      }
      const attachmentId = Crypto.randomUUID()
      const fileUri = await persistMediaFile(
        preview,
        attachmentId,
        extensionForMime(mimeType),
      )
      const byteSize = await fileSize(fileUri)
      await enqueueMedia({
        attachment_id: attachmentId,
        visit_id: visitId,
        patient_id: resolvedPatientId,
        file_uri: fileUri,
        mime_type: mimeType,
        byte_size: byteSize,
        caption,
      })
      setSaved(true)
      setError(null)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    }
  }, [preview, visitId, patientId, mimeType, caption])

  return { saved, setSaved, error, setError, save }
}
