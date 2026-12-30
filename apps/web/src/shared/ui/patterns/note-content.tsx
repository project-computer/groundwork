import { useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { DocumentTextIcon } from '@solar-icons/react/linear/document-text'
import { GalleryOffIcon } from '@solar-icons/react/linear/gallery-off'
import type { Attachment } from '@/shared/domain/types'
import { hasNoteImages, parseNoteSegments, type NoteTextSegment } from '@/shared/lib/note-images'
import { useAttachmentUrlState } from './use-attachment-url'

/**
 * Inline note images: renders a clinical note's text with its markdown-style
 * `![alt](attachment:<id>)` references resolved to the stored photos, in
 * place - the same reading experience as images inside an md note. References
 * to a deleted or unavailable attachment keep their spot as a labelled
 * "Image not found" placeholder instead of a broken image.
 */

const HEADER_RE = /^((?:CC|Hx|PE vitals|PE findings|Assessment|Diagnoses|TX|RX|Plan|Follow-up):)(.*)$/

/** One image reference resolved against the clinic's attachment records. */
const NoteImage = ({
  attachmentId,
  alt,
  attachments,
  compact = false,
}: {
  attachmentId: string
  alt: string
  attachments: Attachment[]
  compact?: boolean
}) => {
  const { t } = useLingui()
  const attachment = attachments.find((row) => row.id === attachmentId)
  const [failed, setFailed] = useState(false)
  const { url, loading } = useAttachmentUrlState(attachment)
  const label = alt || attachment?.caption || t`attachment`
  const isPhoto = attachment?.kind === 'photo'
  const missing = !attachment || !isPhoto || failed || (!loading && !url)

  if (missing) {
    return (
      <span className="note-image-missing" role="img" aria-label={t`Image not found: ${label}`}>
        <GalleryOffIcon size={16} aria-hidden />
        <span>
          <Trans>Image not found</Trans> · {label}
        </span>
      </span>
    )
  }

  if (!url) {
    return (
      <span className="note-image-loading" role="img" aria-label={label}>
        {attachment?.kind === 'photo' ? <GalleryOffIcon size={16} aria-hidden /> : <DocumentTextIcon size={16} aria-hidden />}
        <span>{label}</span>
      </span>
    )
  }

  return (
    <figure className={compact ? 'note-image note-image-compact' : 'note-image'} data-attachment-id={attachmentId}>
      <img src={url} alt={label} loading="lazy" decoding="async" onError={() => setFailed(true)} />
    </figure>
  )
}

type PlacedSegment = { segment: NoteTextSegment; offset: number }

/** Pairs each segment with its character offset so list keys stay stable and unique. */
const placeSegments = (segments: NoteTextSegment[]): PlacedSegment[] => {
  const placed: PlacedSegment[] = []
  let offset = 0
  for (const segment of segments) {
    placed.push({ segment, offset })
    offset += segment.type === 'text' ? segment.value.length : segment.alt.length + segment.id.length + 1
  }
  return placed
}

const splitLinesWithOffset = (value: string): { line: string; offset: number }[] => {
  const rows: { line: string; offset: number }[] = []
  let offset = 0
  for (const line of value.split('\n')) {
    rows.push({ line, offset })
    offset += line.length + 1
  }
  return rows
}

/**
 * Renders note text with inline images. `document` keeps the line structure
 * of the One box note and highlights its section headers; `inline` flows in a
 * summary row or beneath a section field.
 */
export const InlineNoteContent = ({
  text,
  attachments,
  variant = 'document',
  className,
  imagesOnly = false,
}: {
  text: string
  attachments: Attachment[]
  variant?: 'document' | 'inline'
  className?: string
  /** Show only the embedded pictures (live strip under a note while writing). */
  imagesOnly?: boolean
}) => {
  const segments = placeSegments(parseNoteSegments(text))
  if (imagesOnly) {
    const images = segments.filter(
      (placed): placed is PlacedSegment & { segment: Extract<NoteTextSegment, { type: 'image' }> } =>
        placed.segment.type === 'image',
    )
    if (images.length === 0) return null
    return (
      <div className={`note-content note-content-images${className ? ` ${className}` : ''}`} data-testid="note-images">
        {images.map(({ segment, offset }) => (
          <NoteImage
            key={`image-${segment.id}-${offset}`}
            attachmentId={segment.id}
            alt={segment.alt}
            attachments={attachments}
            compact={variant === 'inline'}
          />
        ))}
      </div>
    )
  }
  if (!hasNoteImages(text)) {
    return <span className={className}>{text}</span>
  }
  return (
    <div className={`note-content note-content-${variant}${className ? ` ${className}` : ''}`} data-testid="note-content">
      {segments.map(({ segment, offset }) => {
        if (segment.type === 'image') {
          return (
            <NoteImage
              key={`image-${segment.id}-${offset}`}
              attachmentId={segment.id}
              alt={segment.alt}
              attachments={attachments}
              compact={variant === 'inline'}
            />
          )
        }
        if (variant === 'inline') {
          return (
            <span key={`text-${offset}`} className="note-content-text">
              {segment.value}
            </span>
          )
        }
        return (
          <span key={`text-${offset}`} className="note-content-text note-content-lines">
            {splitLinesWithOffset(segment.value).map(({ line, offset: lineOffset }) => {
              const header = HEADER_RE.exec(line)
              return (
                <span className="note-content-line" key={`line-${lineOffset}`}>
                  {header ? (
                    <>
                      <strong>{header[1]}</strong>
                      {header[2]}
                    </>
                  ) : (
                    line || '\u00a0'
                  )}
                </span>
              )
            })}
          </span>
        )
      })}
    </div>
  )
}
