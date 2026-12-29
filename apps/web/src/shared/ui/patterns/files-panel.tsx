import { useEffect, useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { DocumentTextIcon } from '@solar-icons/react/linear/document-text'
import { GalleryAddIcon } from '@solar-icons/react/linear/gallery-add'
import { LoaderIcon } from '@solar-icons/react/linear/loader'
import { TrashBinTrashIcon } from '@solar-icons/react/linear/trash-bin-trash'
import { Modal } from '@/shared/ui/patterns/modal'
import { EmptyState, Field, Pill } from '@/shared/ui/patterns/fields'
import { reducer, useClinic } from '@/app/store/store'
import { formatBytes, formatDate } from '@/shared/lib/format'
import { deletePhoto, downscaleImage, PhotoError, putPhoto } from '@/shared/api/photos'
import { loadAttachmentUrl } from '@/shared/api/media'
import type { Attachment, Patient, Visit } from '@/shared/domain/types'
import { Button } from '@/shared/ui/button'
import { Input } from '@/shared/ui/input'
import { Select } from '@/shared/ui/select'


/**
 * Documents & photos (design-plan §6.4): choose a file, preview it, add a
 * caption, confirm the destination patient/visit, then the bytes are stored
 * locally and the row is committed with the document. A failed store can be
 * retried without re-selecting the file.
 */
export const FilesPanel = ({ patient, visits, defaultVisitId, inline = false }: { patient: Patient; visits: Visit[]; defaultVisitId?: string; inline?: boolean }) => {
  const { data, dispatch } = useClinic()
  const [pending, setPending] = useState<{ file: File; kind: Attachment['kind']; preview: string | null } | null>(null)
  const [deleting, setDeleting] = useState<Attachment | null>(null)

  const attachments = data.attachments
    .filter((attachment) => attachment.patientId === patient.id)
    .toSorted((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))

  const choose = (kind: Attachment['kind']) => (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    // The preview URL is created where the file is chosen — no effect needed.
    const preview = kind === 'photo' && file.type.startsWith('image/') ? URL.createObjectURL(file) : null
    setPending({ file, kind, preview })
  }

  return (
    <>
      <div className={inline ? 'files-actions files-actions-inline' : 'files-actions'}>
        <label className={inline ? 'text-button' : 'button primary'}>
          <GalleryAddIcon size={15} /> <Trans>Add photo</Trans>
          <input type="file" accept="image/*" className="sr-only" data-testid="photo-input" onChange={choose('photo')} />
        </label>
        <label className={inline ? 'text-button' : 'button secondary'}>
          <DocumentTextIcon size={15} /> <Trans>Add document</Trans>
          <input type="file" accept="application/pdf,text/plain,image/*" className="sr-only" data-testid="document-input" onChange={choose('document')} />
        </label>
        <span className="form-hint">
          <Trans>Saved on this computer first. When clinic sync is on, files upload to the clinic store.</Trans>
        </span>
      </div>
      {attachments.length === 0 ? (
        <EmptyState
          icon={<DocumentTextIcon size={16} />}
          title={<Trans>No photos or documents yet</Trans>}
          hint={<Trans>Add a photo or document to keep it with this patient.</Trans>}
        />
      ) : inline ? (
        <div className="attachment-document" data-testid="attachment-grid">
          {attachments.map((attachment) => (
            <AttachmentFigure key={attachment.id} attachment={attachment} visits={visits} onDelete={() => setDeleting(attachment)} />
          ))}
        </div>
      ) : (
        <div className="attachment-grid" data-testid="attachment-grid">
          {attachments.map((attachment) => (
            <AttachmentTile key={attachment.id} attachment={attachment} visits={visits} onDelete={() => setDeleting(attachment)} />
          ))}
        </div>
      )}
      {pending && <AttachDialog patient={patient} visits={visits} pending={pending} defaultVisitId={defaultVisitId} onClose={() => setPending(null)} />}
      {deleting && (
        <Modal title={<Trans>Remove attachment</Trans>} onClose={() => setDeleting(null)}>
          <p className="form-hint">
            <Trans>
              Removes “{deleting.caption || 'untitled'}” and its stored file from this computer. This cannot be undone.
            </Trans>
          </p>
          <div className="panel-footer">
            <Button type="button" variant="outline" onClick={() => setDeleting(null)}>
              <Trans>Cancel</Trans>
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                void deletePhoto(deleting)
                dispatch({ type: 'attachmentRemove', id: deleting.id })
                setDeleting(null)
              }}
            >
              <TrashBinTrashIcon size={15} /> <Trans>Remove</Trans>
            </Button>
          </div>
        </Modal>
      )}
    </>
  )
}

/** Loads the stored bytes into an <img> source, revoking it on unmount. */
const useAttachmentUrl = (attachment: Attachment): string | null => {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let objectUrl: string | null = null
    let alive = true
    void loadAttachmentUrl(attachment).then((loaded) => {
      if (!alive) {
        if (loaded?.startsWith('blob:')) URL.revokeObjectURL(loaded)
        return
      }
      objectUrl = loaded
      setUrl(loaded)
    })
    return () => {
      alive = false
      if (objectUrl?.startsWith('blob:')) URL.revokeObjectURL(objectUrl)
    }
  }, [attachment])
  return url
}

const AttachmentTile = ({ attachment, visits, onDelete }: { attachment: Attachment; visits: Visit[]; onDelete: () => void }) => {
  const { t } = useLingui()
  const [previewing, setPreviewing] = useState(false)
  const url = useAttachmentUrl(attachment)
  const visit = visits.find((v) => v.id === attachment.visitId)
  return (
    <>
      <figure className="attachment-tile">
        <button type="button" className="attachment-thumb" onClick={() => setPreviewing(true)} aria-label={t`Preview ${attachment.caption || 'attachment'}`}>
          {url && attachment.kind === 'photo' ? <img src={url} alt={attachment.caption || ''} loading="lazy" decoding="async" /> : <DocumentTextIcon size={26} aria-hidden />}
        </button>
        <figcaption>
          <strong>{attachment.caption || t`untitled`}</strong>
          <span>
            <time dateTime={attachment.createdAt}>{formatDate(attachment.createdAt)}</time> · {formatBytes(attachment.bytes)}
            {visit ? ` · ${t`visit`} ${formatDate(visit.openedAt)}` : ''}
            <UploadState attachment={attachment} />
          </span>
        </figcaption>
        <button type="button" className="icon-button attachment-delete" onClick={onDelete} aria-label={t`Remove ${attachment.caption || 'attachment'}`}>
          <TrashBinTrashIcon size={14} aria-hidden />
        </button>
      </figure>
      {previewing && url && <PreviewModal attachment={attachment} url={url} onClose={() => setPreviewing(false)} />}
    </>
  )
}

/** Document-style attachment: the image (or file row) reads as part of the note. */
const AttachmentFigure = ({ attachment, visits, onDelete }: { attachment: Attachment; visits: Visit[]; onDelete: () => void }) => {
  const { t } = useLingui()
  const [previewing, setPreviewing] = useState(false)
  const url = useAttachmentUrl(attachment)
  const visit = visits.find((v) => v.id === attachment.visitId)
  return (
    <>
      <figure className="doc-figure">
        <button
          type="button"
          className="doc-figure-media"
          onClick={() => setPreviewing(true)}
          aria-label={t`Preview ${attachment.caption || 'attachment'}`}
          disabled={!url}
        >
          {url && attachment.kind === 'photo' ? (
            <img src={url} alt={attachment.caption || ''} loading="lazy" decoding="async" />
          ) : (
            <>
              <DocumentTextIcon size={18} aria-hidden />
              <span>{attachment.caption || t`untitled`}</span>
            </>
          )}
        </button>
        <figcaption>
          <span className="doc-figure-caption">{attachment.caption || t`untitled`}</span>
          <span className="doc-figure-meta">
            <time dateTime={attachment.createdAt}>{formatDate(attachment.createdAt)}</time> · {formatBytes(attachment.bytes)}
            {visit ? ` · ${t`visit`} ${formatDate(visit.openedAt)}` : ''}
            <UploadState attachment={attachment} />
          </span>
          <button type="button" className="text-button" onClick={onDelete}>
            <Trans>Remove</Trans>
          </button>
        </figcaption>
      </figure>
      {previewing && url && <PreviewModal attachment={attachment} url={url} onClose={() => setPreviewing(false)} />}
    </>
  )
}

/** Upload lifecycle badge for sync-enabled clinics (local-only files omit it). */
const UploadState = ({ attachment }: { attachment: Attachment }) => {
  if (attachment.uploadStatus === 'pending') {
    return (
      <Pill tone="info">
        <Trans>Upload pending</Trans>
      </Pill>
    )
  }
  if (attachment.uploadStatus === 'failed') {
    return (
      <Pill tone="bad">
        <Trans>Upload failed</Trans>
      </Pill>
    )
  }
  return null
}

const PreviewModal = ({ attachment, url, onClose }: { attachment: Attachment; url: string; onClose: () => void }) => (
  <Modal title={attachment.caption || attachment.kind} subtitle={`${formatDate(attachment.createdAt)} · ${formatBytes(attachment.bytes)}`} onClose={onClose} wide>
    {attachment.kind === 'photo' ? (
      <img src={url} alt={attachment.caption || attachment.kind} className="attachment-full" decoding="async" />
    ) : (
      <embed src={url} type={attachment.mime} title={attachment.caption || attachment.kind} className="attachment-full" />
    )}
  </Modal>
)

interface AttachDialogProps {
  patient: Patient
  visits: Visit[]
  pending: { file: File; kind: Attachment['kind']; preview: string | null }
  defaultVisitId?: string
  onClose: () => void
}

/** Preview → caption → destination → store bytes → commit the row. */
const AttachDialog = ({ patient, visits, pending, defaultVisitId, onClose }: AttachDialogProps) => {
  const { data, dispatch, session } = useClinic()
  const { t } = useLingui()
  const [caption, setCaption] = useState(pending.file.name.replace(/\.[^.]+$/, ''))
  const [visitId, setVisitId] = useState(defaultVisitId ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const isPhoto = pending.kind === 'photo' && pending.preview !== null

  // The blob URL lives exactly as long as the dialog is open.
  useEffect(() => {
    return () => {
      if (pending.preview) URL.revokeObjectURL(pending.preview)
    }
  }, [pending.preview])

  const confirm = () => {
    if (busy) return
    setBusy(true)
    setError(null)
    void (async () => {
      try {
        // Photos are downscaled before storage so they stay fast to browse;
        // documents keep their original bytes. Either way the file stays
        // selected, so a failed store retries without re-choosing it.
        const blob = isPhoto ? await downscaleImage(pending.file) : pending.file
        const id = crypto.randomUUID()
        const stored = await putPhoto(id, blob)
        const attachment: Attachment = {
          id,
          patientId: patient.id,
          visitId: visitId || undefined,
          kind: pending.kind,
          caption: caption.trim(),
          mime: stored.mime,
          bytes: stored.bytes,
          storage: stored.storage,
          storageKey: stored.storageKey,
          contentHash: stored.contentHash,
          uploadStatus: 'pending',
          createdAt: new Date().toISOString(),
        }
        // Learn the verdict from the same reducer, synchronously: accepted
        // closes the dialog; refused (duplicate content, gone patient)
        // deletes the just-stored bytes again and explains why here, so no
        // orphan blob is left behind (BUG-16).
        const simulated = reducer({ data, session }, { type: 'attachmentAdd', attachment })
        dispatch({ type: 'attachmentAdd', attachment })
        const rejection = simulated.session.lastRejection
        if (rejection && rejection !== session.lastRejection) {
          void deletePhoto(attachment)
          setError(rejection.message)
          setBusy(false)
        } else {
          onClose()
        }
      } catch (storeError) {
        setBusy(false)
        setError(storeError instanceof PhotoError ? storeError.message : t`Could not store the file — try again.`)
      }
    })()
  }

  return (
    <Modal title={isPhoto ? <Trans>Attach photo</Trans> : <Trans>Attach document</Trans>} subtitle={patient.name} onClose={busy ? () => {} : onClose}>
      {pending.preview && <img src={pending.preview} alt={t`Selected file preview`} className="attachment-full" decoding="async" />}
      {!pending.preview && (
        <p className="form-hint">
          <Trans>Selected: {pending.file.name}</Trans>
        </p>
      )}
      <Field label={t`Caption (optional)`} htmlFor="attach-caption">
        <Input id="attach-caption" name="caption" autoComplete="off" value={caption} onChange={(event) => setCaption(event.target.value)} />
      </Field>
      <Field label={t`Link to visit (optional)`} htmlFor="attach-visit">
        <Select
          id="attach-visit"
          value={visitId}
          onValueChange={setVisitId}
          options={[
            { value: '', label: <Trans>Not visit-specific</Trans> },
            ...visits.map((visit) => ({ value: visit.id, label: `${formatDate(visit.openedAt)} · ${visit.cc || t`untitled`}` })),
          ]}
        />
      </Field>
      {error && (
        <p className="form-hint is-bad" role="alert">
          {error}
        </p>
      )}
      <div className="panel-footer">
        {busy && (
            <Pill tone="muted" dot>
              <LoaderIcon size={12} className="animate-spin" aria-hidden /> <Trans>Storing…</Trans>
            </Pill>
        )}
        <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
          <Trans>Cancel</Trans>
        </Button>
        <Button type="button" onClick={confirm} disabled={busy} data-testid="attach-confirm">
          <Trans>Attach</Trans>
        </Button>
      </div>
    </Modal>
  )
}
