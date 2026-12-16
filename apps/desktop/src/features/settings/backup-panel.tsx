import { useEffect, useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { ArchiveIcon } from '@solar-icons/react/linear/archive'
import { HistoryIcon } from '@solar-icons/react/linear/history'
import { UploadIcon } from '@solar-icons/react/linear/upload'
import { useClinic, useDataTools, type RestorePreview } from '@/app/store/store'
import { formatBytes, formatDate, formatTime } from '@/shared/lib/format'
import { Button } from '@/shared/ui/button'
import { Modal } from '@/shared/ui/patterns/modal'
import { Panel, Pill } from '@/shared/ui/patterns/fields'

/**
 * Settings → Backup & restore (docs/BACKEND.md B1.1/B1.3). A backup is one
 * file holding the clinic and pharmacy records and every photo; restoring
 * it on any device brings the clinic back. The panel only describes the
 * flow — the store verifies, restores and audits it.
 */

type Notice = { tone: 'ok' | 'bad'; text: string }

const countLine = (manifest: RestorePreview['manifest']): string => {
  const counts = manifest.counts
  const pharmacyCounts = manifest.pharmacyCounts
  const pharmacyLine = pharmacyCounts ? ` · ${pharmacyCounts.products ?? 0} products · ${pharmacyCounts.sales ?? 0} sales` : ''
  return `${counts.patients ?? 0} patients · ${counts.visits ?? 0} visits · ${counts.attachments ?? 0} attachments${pharmacyLine}`
}

const hasPharmacyRecords = (manifest: RestorePreview['manifest']): boolean =>
  manifest.version >= 2 && !!manifest.pharmacySha256

const BackupPanelBody = () => {
  const { data } = useClinic()
  const tools = useDataTools()
  const { t } = useLingui()
  const [notice, setNotice] = useState<Notice | null>(null)
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState<RestorePreview | null>(null)
  const [snapshots, setSnapshots] = useState<Awaited<ReturnType<typeof tools.snapshots>>>([])
  const [status, setStatus] = useState<Awaited<ReturnType<typeof tools.status>> | null>(null)

  const documentSize = new TextEncoder().encode(JSON.stringify(data)).length

  const refresh = async () => {
    const [rows, health] = await Promise.all([tools.snapshots(), tools.status()])
    setSnapshots(rows)
    setStatus(health)
  }

  useEffect(() => {
    let alive = true
    void Promise.all([tools.snapshots(), tools.status()]).then(([rows, health]) => {
      if (!alive) return
      setSnapshots(rows)
      setStatus(health)
    })
    return () => {
      alive = false
    }
    // Loaded once on mount: the snapshot list does not follow the document,
    // and `tools` changes with it, so depending on it would refetch every edit.
    // oxlint-disable-next-line react/exhaustive-effect-dependencies, react-hooks/exhaustive-deps
  }, [])

  const run = async (work: () => Promise<void>) => {
    setBusy(true)
    setNotice(null)
    try {
      await work()
    } catch (error) {
      setNotice({ tone: 'bad', text: error instanceof Error ? error.message : String(error) })
    } finally {
      setBusy(false)
    }
  }

  const backup = () =>
    run(async () => {
      const location = await tools.backup()
      if (location) setNotice({ tone: 'ok', text: t`Backup saved: ${location}` })
      await refresh()
    })

  const pick = () =>
    run(async () => {
      const next = await tools.previewRestore()
      if (next) setPreview(next)
    })

  const pickSnapshot = (snapshot: (typeof snapshots)[number]) =>
    run(async () => {
      setPreview(await tools.previewSnapshot(snapshot))
    })

  const confirm = () =>
    run(async () => {
      if (!preview) return
      const report = await preview.confirm()
      setPreview(null)
      const restoredText = report.rollbackPath
        ? t`Records restored from the backup of ${formatDate(report.manifest.createdAt)}. The previous data was kept at ${report.rollbackPath}.`
        : t`Records restored from the backup of ${formatDate(report.manifest.createdAt)}.`
      setNotice({
        tone: 'ok',
        text: report.hasPharmacyRecords
          ? restoredText
          : `${restoredText} ${t`This backup has no pharmacy records, so the current pharmacy records were left unchanged.`}`,
      })
      await refresh()
    })

  const database = status?.database
  const missingFiles = status?.missingFiles ?? []

  return (
    <>
      {notice && (
        <p className={`form-hint${notice.tone === 'bad' ? ' is-bad' : ''}`} role={notice.tone === 'bad' ? 'alert' : 'status'}>
          {notice.text}
        </p>
      )}
      <div className="export-card">
        <div className="export-icon" aria-hidden>
          <ArchiveIcon size={20} />
        </div>
        <div>
          <strong>
            <Trans>Full backup</Trans>
          </strong>
          <span>
            <Trans>One file with the clinic records, pharmacy records and every photo. Restore it on any device.</Trans>
          </span>
        </div>
        <Button type="button" data-testid="backup-create" disabled={busy} onClick={() => void backup()}>
          <Trans>Back up</Trans>
        </Button>
        <Button type="button" variant="outline" data-testid="backup-restore" disabled={busy} onClick={() => void pick()}>
          <UploadIcon size={15} aria-hidden /> <Trans>Restore…</Trans>
        </Button>
      </div>
      <p className="form-hint">
        <Trans>
          This document is {formatBytes(documentSize)} of JSON. Photos are stored separately and are included in a backup.
        </Trans>
      </p>

      {snapshots.length > 0 && (
        <>
          <h3 className="form-section-title">
            <HistoryIcon size={15} aria-hidden /> <Trans>Daily snapshots</Trans>
          </h3>
          <p className="form-hint">
            <Trans>The last seven days are kept automatically on this computer.</Trans>
          </p>
          <ul className="snapshot-list">
            {snapshots.map((snapshot) => (
              <li key={snapshot.path} className="snapshot-row">
                <span>
                  <strong>{formatDate(snapshot.manifest.createdAt)}</strong> · {formatTime(snapshot.manifest.createdAt)} · {countLine(snapshot.manifest)}
                </span>
                <Button type="button" size="sm" variant="outline" disabled={busy} data-testid="snapshot-restore" onClick={() => void pickSnapshot(snapshot)}>
                  <Trans>Restore…</Trans>
                </Button>
              </li>
            ))}
          </ul>
        </>
      )}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {database && (
          <span className="form-hint">
            {database.ok ? <Pill tone="ok">{t`Local database: OK`}</Pill> : <Pill tone="bad">{t`Local database needs attention`}</Pill>}
            {database.recoveredFrom && <span> {t`An unreadable database was kept as ${database.recoveredFrom}. Restore a backup to bring the records back.`}</span>}
          </span>
        )}
        {missingFiles.length > 0 && (
          <span className="form-hint is-bad">
            {t`${missingFiles.length} attachment files are missing from this computer. Restore a backup to bring them back.`} {missingFiles.join(', ')}
          </span>
        )}
      </div>

      {preview && (
        <Modal
          title={t`Restore this backup?`}
          onClose={() => {
            if (!busy) setPreview(null)
          }}
        >
          <div className="flex flex-col gap-2">
            <p>
              <Trans>
                This will replace everything on this computer with the backup from {formatDate(preview.manifest.createdAt)}.
              </Trans>
            </p>
            <p className="form-hint">
              {preview.manifest.clinic.name} · {countLine(preview.manifest)}
            </p>
            {preview.manifest.missing.length > 0 && (
              <p className="form-hint is-bad" role="alert">
                <Trans>{preview.manifest.missing.length} photo files were already missing when this backup was made.</Trans>
              </p>
            )}
            {!hasPharmacyRecords(preview.manifest) && (
              <p className="form-hint" role="status">
                <Trans>This backup has no pharmacy records. Restoring it will leave the current pharmacy records unchanged.</Trans>
              </p>
            )}
            <p className="form-hint">
              <Trans>Export a backup first — restoring replaces the current data. On desktop the replaced data is kept as a rollback backup; in the browser no rollback is kept.</Trans>
            </p>
            <p className="form-hint">
              <Trans>If sync is on, the restored records will be uploaded at the next sync.</Trans>
            </p>
            <div className="data-actions">
              <Button type="button" variant="destructive" disabled={busy} data-testid="backup-restore-confirm" onClick={() => void confirm()}>
                <Trans>Restore</Trans>
              </Button>
              <Button type="button" variant="ghost" disabled={busy} onClick={() => setPreview(null)}>
                <Trans>Cancel</Trans>
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </>
  )
}

export const BackupPanel = () => {
  const { t } = useLingui()
  return (
    <Panel title={t`Backup & restore`} description={t`Keep a copy of everything, and bring it back on any device.`}>
      <BackupPanelBody />
    </Panel>
  )
}
