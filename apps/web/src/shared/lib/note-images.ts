/**
 * Inline note images: a clinical note stays plain text (so it syncs, prints
 * and round-trips through the encounter serializer), and a pasted photo is
 * referenced with markdown-style syntax pointing at an Attachment row:
 *
 *   ![Pasted image](attachment:<attachmentId>)
 *
 * The reader (NoteContent) resolves those references to the stored photo and
 * renders it in place, the way the md reader shows local images inline. The
 * token carries no bytes itself - the attachment keeps them in the same store
 * as every other photo and follows the normal upload/sync lifecycle.
 */

export type NoteTextSegment =
  | { type: 'text'; value: string }
  | { type: 'image'; id: string; alt: string }

const IMAGE_PATTERN = /!\[([^\]\n]*)\]\(attachment:([A-Za-z0-9_-]+)\)/g

const sanitizeAlt = (alt: string): string =>
  alt
    .replaceAll('[', ' ')
    .replaceAll(']', ' ')
    .replaceAll('\r', ' ')
    .replaceAll('\n', ' ')
    .replace(/\s+/g, ' ')
    .trim()

/** Builds the markdown-style reference to an attachment for a note field. */
export const noteImageToken = (attachmentId: string, alt: string): string =>
  `![${sanitizeAlt(alt)}](attachment:${attachmentId})`

/** Splits note text into plain-text and inline-image segments, in order. */
export const parseNoteSegments = (text: string): NoteTextSegment[] => {
  const segments: NoteTextSegment[] = []
  let cursor = 0
  for (const match of text.matchAll(new RegExp(IMAGE_PATTERN.source, 'g'))) {
    const index = match.index ?? 0
    if (index > cursor) segments.push({ type: 'text', value: text.slice(cursor, index) })
    segments.push({ type: 'image', id: match[2], alt: match[1] })
    cursor = index + match[0].length
  }
  if (cursor < text.length) segments.push({ type: 'text', value: text.slice(cursor) })
  return segments
}

/** True when the text references at least one inline attachment. */
export const hasNoteImages = (text: string): boolean => parseNoteSegments(text).some((segment) => segment.type === 'image')

/** Referenced attachment ids in order of appearance (duplicates removed). */
export const noteImageIds = (text: string): string[] => {
  const ids: string[] = []
  for (const segment of parseNoteSegments(text)) {
    if (segment.type === 'image' && !ids.includes(segment.id)) ids.push(segment.id)
  }
  return ids
}

/** Replaces the selection range with text; returns the next text and caret. */
export const insertTextAt = (
  value: string,
  start: number,
  end: number,
  insert: string,
): { value: string; caret: number } => {
  const from = Math.max(0, Math.min(start, value.length))
  const to = Math.max(from, Math.min(end, value.length))
  return {
    value: `${value.slice(0, from)}${insert}${value.slice(to)}`,
    caret: from + insert.length,
  }
}
