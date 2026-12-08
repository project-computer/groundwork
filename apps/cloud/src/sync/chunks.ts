/**
 * D1 caps a row at 2,000,000 bytes, so one clinic document cannot live in one
 * column forever. It is stored as ordered chunks and reassembled on pull.
 *
 * `CHUNK_CHARS` is deliberately conservative: a JavaScript string counts code
 * units, and one code unit can be 4 UTF-8 bytes, so 250,000 code units are at
 * most 1,000,000 bytes — half the row limit, leaving room for the rest of the
 * row. Chunks never split a surrogate pair: a lone half would be replaced by
 * U+FFFD when SQLite encodes it as UTF-8, silently corrupting the document.
 */

export const CHUNK_CHARS = 250_000

export const splitText = (text: string, maxChars = CHUNK_CHARS): string[] => {
  if (maxChars < 2) throw new Error('maxChars must be at least 2')
  const chunks: string[] = []
  let start = 0
  while (start < text.length) {
    let end = Math.min(start + maxChars, text.length)
    if (end < text.length) {
      const last = text.charCodeAt(end - 1)
      // A high surrogate at the edge would be separated from its low half.
      if (last >= 0xd800 && last <= 0xdbff) end -= 1
    }
    chunks.push(text.slice(start, end))
    start = end
  }
  return chunks.length ? chunks : ['']
}

export const joinChunks = (chunks: readonly string[]): string => chunks.join('')
