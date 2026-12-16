import { useEffect, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import type { BackupManifest } from '@groundwork/clinic-core'
import { useTheme } from '../../components/theme'
import { currentLocale, translate } from '../../lib/i18n'
import { useMobileStore, type MobileRestorePreview, type MobileSnapshotSummary } from '../../store/mobile-store'

/** Settings → Backup & restore (B1.1); the store packs, verifies and applies. */

type Notice = { tone: 'ok' | 'bad'; text: string }

const formatBackupDate = (iso: string): string =>
  new Date(iso).toLocaleDateString(currentLocale() === 'th' ? 'th-TH' : 'en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })

const countLine = (manifest: BackupManifest): string =>
  translate('{0} patients · {1} visits · {2} attachments', {
    0: manifest.counts.patients ?? 0,
    1: manifest.counts.visits ?? 0,
    2: manifest.counts.attachments ?? 0,
  })

const hasPharmacyRecords = (manifest: BackupManifest): boolean =>
  manifest.version >= 2 && !!manifest.pharmacySha256

const pharmacyNote = (): string =>
  translate('This backup also has pharmacy records. This device does not keep pharmacy records yet, so they will not be restored here.')

export const BackupPanel = () => {
  const theme = useTheme()
  const { createBackup, previewRestore, listSnapshots, previewSnapshot } = useMobileStore()
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [preview, setPreview] = useState<MobileRestorePreview | null>(null)
  const [snapshots, setSnapshots] = useState<MobileSnapshotSummary[]>([])

  useEffect(() => {
    let alive = true
    void listSnapshots()
      .then((rows) => {
        if (alive) setSnapshots(rows)
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [listSnapshots])

  const run = async (work: () => Promise<void>): Promise<void> => {
    setBusy(true)
    setNotice(null)
    try {
      await work()
    } catch (error) {
      setNotice({ tone: 'bad', text: translate(error instanceof Error ? error.message : String(error)) })
    } finally {
      setBusy(false)
    }
  }

  const backup = (): Promise<void> =>
    run(async () => {
      const fileName = await createBackup()
      setNotice({ tone: 'ok', text: translate('Backup saved: {location}', { location: fileName }) })
    })

  const pick = (): Promise<void> =>
    run(async () => {
      const next = await previewRestore()
      if (next) setPreview(next)
    })

  const pickSnapshot = (snapshot: MobileSnapshotSummary): Promise<void> =>
    run(async () => {
      setPreview(await previewSnapshot(snapshot))
    })

  const confirm = (): Promise<void> =>
    run(async () => {
      if (!preview) return
      const report = await preview.confirm()
      setPreview(null)
      const restored = translate('Records restored from the backup of {0}.', { 0: formatBackupDate(report.manifest.createdAt) })
      setNotice({
        tone: 'ok',
        text: report.hasPharmacyRecords ? `${restored} ${pharmacyNote()}` : restored,
      })
    })

  return (
    <View style={styles.root}>
      <Text style={[styles.section, { color: theme.mutedForeground }]} accessibilityRole="header">
        {translate('Backup & restore')}
      </Text>
      <Text style={[styles.body, { color: theme.mutedForeground }]}>{translate('Keep a copy of everything, and bring it back on any device.')}</Text>
      <Text style={[styles.body, { color: theme.mutedForeground }]}>
        {translate('One file with the clinic records and every photo. Restore it on any device.')}
      </Text>
      {notice ? (
        <Text
          style={[styles.body, { color: notice.tone === 'bad' ? theme.destructive : theme.mutedForeground }]}
          accessibilityRole={notice.tone === 'bad' ? 'alert' : 'status'}
          testID="settings-backup-notice"
        >
          {notice.text}
        </Text>
      ) : null}
      <Pressable
        testID="settings-backup-create"
        accessibilityRole="button"
        disabled={busy}
        onPress={() => void backup()}
        style={[styles.button, { backgroundColor: theme.primary, opacity: busy ? 0.6 : 1 }]}
      >
        <Text style={[styles.buttonLabel, { color: theme.primaryForeground }]}>{translate('Back up now')}</Text>
      </Pressable>
      <Pressable
        testID="settings-backup-restore"
        accessibilityRole="button"
        disabled={busy}
        onPress={() => void pick()}
        style={[styles.outlineButton, { borderColor: theme.border, opacity: busy ? 0.6 : 1 }]}
      >
        <Text style={[styles.outlineLabel, { color: theme.primary }]}>{translate('Restore…')}</Text>
      </Pressable>
      {snapshots.length > 0 ? (
        <View style={styles.root} testID="settings-snapshots">
          <Text style={[styles.section, { color: theme.mutedForeground }]} accessibilityRole="header">
            {translate('Daily snapshots')}
          </Text>
          <Text style={[styles.body, { color: theme.mutedForeground }]}>{translate('The last seven days are kept automatically on this phone.')}</Text>
          {snapshots.map((snapshot) => (
            <View key={snapshot.file} style={styles.snapshotRow}>
              <Text style={[styles.body, { color: theme.foreground }]}>
                {formatBackupDate(snapshot.manifest.createdAt)} · {countLine(snapshot.manifest)}
              </Text>
              <Pressable
                testID={`settings-snapshot-restore-${snapshot.file}`}
                accessibilityRole="button"
                disabled={busy}
                onPress={() => void pickSnapshot(snapshot)}
                style={[styles.snapshotButton, { borderColor: theme.border, opacity: busy ? 0.6 : 1 }]}
              >
                <Text style={[styles.outlineLabel, { color: theme.primary }]}>{translate('Restore…')}</Text>
              </Pressable>
            </View>
          ))}
        </View>
      ) : null}
      {preview ? (
        <View style={[styles.preview, { borderColor: theme.border }]} testID="settings-backup-preview">
          <Text style={[styles.previewTitle, { color: theme.foreground }]} accessibilityRole="header">
            {translate('Restore this backup?')}
          </Text>
          <Text style={[styles.body, { color: theme.mutedForeground }]}>
            {translate('This will replace everything on this device with the backup from {0}.', { 0: formatBackupDate(preview.manifest.createdAt) })}
          </Text>
          <Text style={[styles.body, { color: theme.mutedForeground }]}>
            {preview.manifest.clinic.name} · {countLine(preview.manifest)}
          </Text>
          {preview.manifest.missing.length > 0 ? (
            <Text style={[styles.body, { color: theme.destructive }]} accessibilityRole="alert">
              {translate('{0} photo files were already missing when this backup was made.', { 0: preview.manifest.missing.length })}
            </Text>
          ) : null}
          {hasPharmacyRecords(preview.manifest) ? <Text style={[styles.body, { color: theme.mutedForeground }]}>{pharmacyNote()}</Text> : null}
          <Text style={[styles.body, { color: theme.mutedForeground }]}>{translate('If sync is on, the restored records will be uploaded at the next sync.')}</Text>
          <Pressable
            testID="settings-backup-confirm"
            accessibilityRole="button"
            disabled={busy}
            onPress={() => void confirm()}
            style={[styles.button, { backgroundColor: theme.destructive, opacity: busy ? 0.6 : 1 }]}
          >
            <Text style={[styles.buttonLabel, { color: theme.primaryForeground }]}>{translate('Restore')}</Text>
          </Pressable>
          <Pressable testID="settings-backup-cancel" accessibilityRole="button" disabled={busy} onPress={() => setPreview(null)} style={[styles.outlineButton, { borderColor: theme.border }]}>
            <Text style={[styles.outlineLabel, { color: theme.primary }]}>{translate('Cancel')}</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  root: { gap: 12 },
  section: { fontSize: 13, fontWeight: '700', textTransform: 'uppercase' },
  body: { fontSize: 14, lineHeight: 20 },
  preview: { gap: 10, borderWidth: 1, borderRadius: 12, padding: 12 },
  previewTitle: { fontSize: 16, fontWeight: '700' },
  button: { minHeight: 52, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  buttonLabel: { fontSize: 16, fontWeight: '700' },
  outlineButton: { minHeight: 52, borderRadius: 12, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  outlineLabel: { fontSize: 16, fontWeight: '700' },
  snapshotRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  snapshotButton: { minHeight: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center', borderWidth: 1, paddingHorizontal: 14 },
})
