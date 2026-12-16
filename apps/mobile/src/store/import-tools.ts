import {
  CLINIC_STATE_COLLECTIONS,
  decodeText,
  parseClinicState,
  parseSpreadsheet,
  type Action,
  type ClinicState,
  type ImportRow,
  type ImportSkipped,
  type Patient,
} from '@groundwork/clinic-core'

export interface PickedDocument {
  name: string
  bytes: Uint8Array
}

/** null = canceled. */
export interface DocumentPickerPort {
  pickDocument(): Promise<PickedDocument | null>
}

export interface MobileImportPreview {
  kind: 'csv' | 'document'
  fileName: string
  sourceHash: string
  alreadyImportedAt?: string
  rows?: ImportRow[]
  skipped?: ImportSkipped[]
  unmatchedHeaders?: string[]
  document?: unknown
  counts?: Record<string, number>
  /** Added Patients whose MRN duplicates an existing one (reducer renumbers). */
  renumberedPatients?: number
}

const countRenumberedPatients = (local: Patient[], incoming: Patient[]): number => {
  const localIds = new Set(local.map((patient) => patient.id))
  const seen = new Set<string>()
  let renumbered = 0
  for (const patient of [...local, ...incoming.filter((candidate) => !localIds.has(candidate.id))]) {
    if (seen.has(patient.mrn)) {
      renumbered += 1
    } else {
      seen.add(patient.mrn)
    }
  }
  return renumbered
}

/** Throws stable `import.*` codes. */
export const buildImportPreview = async (
  picked: PickedDocument,
  data: ClinicState,
  sha256Hex: (bytes: Uint8Array) => string,
): Promise<MobileImportPreview> => {
  const sourceHash = sha256Hex(picked.bytes)
  const alreadyImportedAt = data.audit.find((event) => event.action === 'clinic.import' && event.summary.includes(sourceHash.slice(0, 8)))?.occurredAt
  const text = decodeText(picked.bytes)
  if (text.trimStart().startsWith('{')) {
    let raw: unknown
    try {
      raw = JSON.parse(text)
    } catch {
      throw new Error('import.invalid_json')
    }
    const wrapped = raw as { format?: string; state?: unknown }
    const document = wrapped.format === 'vetcare-export' ? wrapped.state : raw
    const state = parseClinicState(document)
    if (!state) throw new Error('import.invalid_document')
    const counts = Object.fromEntries(CLINIC_STATE_COLLECTIONS.map((key) => [key, state[key].length]))
    return {
      kind: 'document' as const,
      fileName: picked.name,
      sourceHash,
      alreadyImportedAt,
      document,
      counts,
      renumberedPatients: countRenumberedPatients(data.patients, state.patients),
    }
  }
  const spreadsheet = parseSpreadsheet(text)
  return { kind: 'csv' as const, fileName: picked.name, sourceHash, alreadyImportedAt, rows: spreadsheet.rows, skipped: spreadsheet.skipped, unmatchedHeaders: spreadsheet.unmatched }
}

export const applyImportPreview = (dispatch: (action: Action) => void, preview: MobileImportPreview): void => {
  if (preview.kind === 'csv' && preview.rows) {
    dispatch({ type: 'importRows', rows: preview.rows, source: preview.fileName, sourceHash: preview.sourceHash })
  } else if (preview.kind === 'document') {
    dispatch({ type: 'importDocument', document: preview.document, source: preview.fileName, sourceHash: preview.sourceHash })
  }
}
