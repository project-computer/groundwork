/**
 * Spreadsheet text decoding for the importer (docs/BACKEND.md B2).
 * Thai Excel saves CSV as Windows-874 (TIS-620), not UTF-8 — decode UTF-8
 * strictly first, and fall back only when the bytes are not valid UTF-8.
 */

/** Strips the byte-order mark Excel writes. */
const stripBom = (text: string): string => (text.startsWith('\uFEFF') ? text.slice(1) : text)

export const decodeText = (bytes: Uint8Array): string => {
  try {
    return stripBom(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  } catch {
    // Windows-874 is the encoding Thai Excel writes; unknown bytes become U+FFFD.
    return stripBom(new TextDecoder('windows-874').decode(bytes))
  }
}
