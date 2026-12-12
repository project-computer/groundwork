/**
 * A small CSV reader for the importer: quotes (with "" escapes), commas
 * inside quotes, CRLF and LF line endings, and blank lines skipped. Excel
 * exports are exactly this dialect. No dependency, no dialect guessing.
 */

export interface CsvRecord {
  /** 1-based record number in the file, for the skip report. */
  line: number
  cells: string[]
}

export const parseCsv = (text: string): CsvRecord[] => {
  const records: CsvRecord[] = []
  let cells: string[] = []
  let cell = ''
  let quoted = false
  let line = 1
  let recordLine = 1
  let touched = false

  const endRecord = () => {
    cells.push(cell)
    if (touched || cells.some((value) => value.trim() !== '')) {
      records.push({ line: recordLine, cells })
    }
    cells = []
    cell = ''
    touched = false
    recordLine = line + 1
  }

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (quoted) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          cell += '"'
          index += 1
        } else {
          quoted = false
        }
      } else {
        if (char === '\n') line += 1
        cell += char
      }
      touched = true
      continue
    }
    if (char === '"') {
      quoted = true
      touched = true
    } else if (char === ',') {
      cells.push(cell)
      cell = ''
      touched = true
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[index + 1] === '\n') index += 1
      endRecord()
      line += 1
    } else {
      cell += char
      touched = true
    }
  }
  if (touched || cell !== '' || cells.length > 0) endRecord()
  return records
}
