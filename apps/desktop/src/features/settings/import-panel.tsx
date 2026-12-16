import { useRef, useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { UploadIcon } from '@solar-icons/react/linear/upload'
import { useClinic, useImportTools, type ImportPreview } from '@/app/store/store'
import { formatDate } from '@/shared/lib/format'
import { Button } from '@/shared/ui/button'
import { Panel } from '@/shared/ui/patterns/fields'

/**
 * Settings → Import records (docs/architecture.md). A spreadsheet of owners,
 * patients and visits, or a VetCare export file. The file is parsed and
 * reported first; only an explicit confirm dispatches the one audited import.
 */

const MAX_LISTED = 8

const ImportPanelBody = () => {
  const { session } = useClinic()
  const tools = useImportTools()
  const { t } = useLingui()
  const [preview, setPreview] = useState<ImportPreview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  const skipReason = (reason: string): string => {
    if (reason === 'patient.name_missing') return t`No patient name`
    if (reason === 'owner.name_missing') return t`No owner name`
    if (reason === 'visit.date_invalid') return t`The visit date could not be read, so the note was not imported`
    return reason
  }

  const messageFor = (thrown: unknown): string => {
    const code = thrown instanceof Error ? thrown.message : String(thrown)
    if (code === 'import.invalid_json') return t`That file is not valid JSON.`
    if (code === 'import.invalid_document') return t`That file is not a VetCare clinic document.`
    return code
  }

  const read = async (file: File | undefined) => {
    if (!file) return
    setBusy(true)
    setError(null)
    setPreview(null)
    try {
      setPreview(await tools.preview(file))
    } catch (thrown) {
      setError(messageFor(thrown))
    } finally {
      setBusy(false)
      if (input.current) input.current.value = ''
    }
  }

  const report = session.lastImport

  return (
    <>
      <input
        ref={input}
        type="file"
        accept=".csv,.json,text/csv,application/json"
        className="hidden"
        data-testid="import-file"
        onChange={(event) => void read(event.target.files?.[0])}
      />
      <div className="data-actions">
        <Button type="button" disabled={busy} data-testid="import-pick" onClick={() => input.current?.click()}>
          <UploadIcon size={15} aria-hidden /> <Trans>Choose a file…</Trans>
        </Button>
        <span className="form-hint">
          <Trans>CSV from a spreadsheet, or a VetCare export (.json).</Trans>
        </span>
      </div>

      {error && (
        <p className="form-hint is-bad" role="alert">
          {error}
        </p>
      )}

      {report && !preview && (
        <p className="form-hint" role="status">
          <Trans>
            Imported {report.patientsAdded} patients and {report.visitsAdded} visits.
          </Trans>{' '}
          {report.patientsSkipped > 0 && (
            <Trans>{report.patientsSkipped} patients already existed and were not duplicated.</Trans>
          )}{' '}
          {report.recordsKept > 0 && <Trans>{report.recordsKept} records were kept as they were.</Trans>}
        </p>
      )}

      {preview && (
        <div className="import-preview" data-testid="import-preview">
          <strong>{preview.fileName}</strong>
          {preview.alreadyImportedAt && (
            <p className="form-hint is-bad">
              <Trans>This exact file was already imported on {formatDate(preview.alreadyImportedAt)}. Importing it again adds nothing that already exists.</Trans>
            </p>
          )}
          {preview.kind === 'document' ? (
            <p className="form-hint">
              <Trans>
                A clinic file with {preview.counts?.patients ?? 0} patients, {preview.counts?.visits ?? 0} visits and {preview.counts?.attachments ?? 0} attachments. Records that already exist here are kept as they are.
              </Trans>
            </p>
          ) : (
            <>
              <p className="form-hint">
                <Trans>{preview.rows?.length ?? 0} rows ready to import.</Trans>
                {(preview.skipped?.length ?? 0) > 0 && <Trans> {preview.skipped?.length} rows will be skipped.</Trans>}
              </p>
              {(preview.unmatchedHeaders?.length ?? 0) > 0 && (
                <p className="form-hint">
                  <Trans>Columns not used: {preview.unmatchedHeaders?.join(', ')}</Trans>
                </p>
              )}
              {(preview.skipped?.length ?? 0) > 0 && (
                <ul className="import-skipped">
                  {preview.skipped?.slice(0, MAX_LISTED).map((entry) => (
                    <li key={`${entry.line}-${entry.reason}`}>
                      {entry.line !== undefined && <Trans>Row {entry.line}: </Trans>}
                      {skipReason(entry.reason)}
                    </li>
                  ))}
                  {(preview.skipped?.length ?? 0) > MAX_LISTED && (
                    <li>
                      <Trans>…and {(preview.skipped?.length ?? 0) - MAX_LISTED} more.</Trans>
                    </li>
                  )}
                </ul>
              )}
            </>
          )}
          <div className="data-actions">
            <Button type="button" data-testid="import-confirm" onClick={() => {
              tools.apply(preview)
              setPreview(null)
            }}>
              <Trans>Import</Trans>
            </Button>
            <Button type="button" variant="ghost" onClick={() => setPreview(null)}>
              <Trans>Cancel</Trans>
            </Button>
          </div>
        </div>
      )}
    </>
  )
}

export const ImportPanel = () => {
  const { t } = useLingui()
  return (
    <Panel title={t`Import records`} description={t`Bring owners, patients and visits in from a spreadsheet or another VetCare install.`}>
      <ImportPanelBody />
    </Panel>
  )
}
