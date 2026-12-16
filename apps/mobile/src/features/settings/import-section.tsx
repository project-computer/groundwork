import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useTheme } from '../../components/theme'
import { currentLocale, translate } from '../../lib/i18n'
import { applyImportPreview, type MobileImportPreview } from '../../store/import-tools'
import { useMobileStore } from '../../store/mobile-store'

const MAX_LISTED = 8

const formatDate = (iso: string): string =>
  new Date(iso).toLocaleDateString(currentLocale() === 'th' ? 'th-TH' : 'en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })

const skipReason = (reason: string): string => {
  if (reason === 'patient.name_missing') return translate('No patient name')
  if (reason === 'owner.name_missing') return translate('No owner name')
  if (reason === 'visit.date_invalid') return translate('The visit date could not be read, so the note was not imported')
  return reason
}

const messageFor = (thrown: unknown): string => {
  const code = thrown instanceof Error ? thrown.message : String(thrown)
  if (code === 'import.invalid_json') return translate('That file is not valid JSON.')
  if (code === 'import.invalid_document') return translate('That file is not a VetCare clinic document.')
  return code
}

export const ImportSection = () => {
  const theme = useTheme()
  const { store, dispatch, pickDocument, previewImport } = useMobileStore()
  const [preview, setPreview] = useState<MobileImportPreview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const pick = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    setPreview(null)
    try {
      const picked = await pickDocument()
      if (!picked) return
      setPreview(await previewImport(picked))
    } catch (thrown) {
      setError(messageFor(thrown))
    } finally {
      setBusy(false)
    }
  }

  const confirm = (): void => {
    if (!preview) return
    applyImportPreview(dispatch, preview)
    setPreview(null)
  }

  const report = store.session.lastImport

  return (
    <View style={styles.root}>
      <Pressable
        testID="settings-import-pick"
        accessibilityRole="button"
        disabled={busy}
        onPress={() => void pick()}
        style={[styles.button, { backgroundColor: theme.primary, opacity: busy ? 0.6 : 1 }]}
      >
        <Text style={[styles.buttonLabel, { color: theme.primaryForeground }]}>{translate('Choose a file…')}</Text>
      </Pressable>
      <Text style={[styles.body, { color: theme.mutedForeground }]}>{translate('CSV from a spreadsheet, or a VetCare export (.json).')}</Text>

      {error ? (
        <Text style={[styles.error, { color: theme.destructive }]} accessibilityRole="alert" testID="settings-import-error">
          {error}
        </Text>
      ) : null}

      {report && !preview ? (
        <Text style={[styles.body, { color: theme.mutedForeground }]} testID="settings-import-report">
          {`${translate('Imported')} ${report.patientsAdded} ${translate('patients and')} ${report.visitsAdded} ${translate('visits.')}`}
          {report.patientsSkipped > 0 ? ` ${report.patientsSkipped} ${translate('patients already existed and were not duplicated.')}` : ''}
          {report.recordsKept > 0 ? ` ${report.recordsKept} ${translate('records were kept as they were.')}` : ''}
        </Text>
      ) : null}

      {preview ? (
        <View style={styles.root} testID="settings-import-preview">
          <Text style={[styles.body, { color: theme.foreground }]}>{preview.fileName}</Text>
          {preview.alreadyImportedAt ? (
            <Text style={[styles.error, { color: theme.destructive }]}>
              {`${translate('This exact file was already imported on')} ${formatDate(preview.alreadyImportedAt)}${translate('. Importing it again adds nothing that already exists.')}`}
            </Text>
          ) : null}
          {preview.kind === 'document' ? (
            <>
              <Text style={[styles.body, { color: theme.mutedForeground }]}>
                {`${translate('A clinic file with')} ${preview.counts?.patients ?? 0} ${translate('patients,')} ${preview.counts?.visits ?? 0} ${translate('visits and')} ${preview.counts?.attachments ?? 0} ${translate('attachments. Records that already exist here are kept as they are.')}`}
              </Text>
              {(preview.renumberedPatients ?? 0) > 0 ? (
                <Text style={[styles.body, { color: theme.mutedForeground }]}>
                  {`${preview.renumberedPatients} ${translate('patients have an MRN that already exists here and will be renumbered to a new MRN.')}`}
                </Text>
              ) : null}
            </>
          ) : (
            <>
              <Text style={[styles.body, { color: theme.mutedForeground }]}>
                {`${preview.rows?.length ?? 0} ${translate('rows ready to import.')}`}
                {(preview.skipped?.length ?? 0) > 0 ? ` ${(preview.skipped?.length ?? 0)} ${translate('rows will be skipped.')}` : ''}
              </Text>
              {(preview.unmatchedHeaders?.length ?? 0) > 0 ? (
                <Text style={[styles.body, { color: theme.mutedForeground }]}>
                  {`${translate('Columns not used:')} ${preview.unmatchedHeaders?.join(', ')}`}
                </Text>
              ) : null}
              {(preview.skipped?.length ?? 0) > 0 ? (
                <View style={styles.root}>
                  {preview.skipped?.slice(0, MAX_LISTED).map((entry) => (
                    <Text key={`${entry.line}-${entry.reason}`} style={[styles.body, { color: theme.mutedForeground }]}>
                      {entry.line !== undefined ? `${translate('Row')} ${entry.line}: ` : ''}
                      {skipReason(entry.reason)}
                    </Text>
                  ))}
                  {(preview.skipped?.length ?? 0) > MAX_LISTED ? (
                    <Text style={[styles.body, { color: theme.mutedForeground }]}>
                      {`${translate('…and')} ${(preview.skipped?.length ?? 0) - MAX_LISTED} ${translate('more.')}`}
                    </Text>
                  ) : null}
                </View>
              ) : null}
            </>
          )}
          <Pressable testID="settings-import-confirm" accessibilityRole="button" onPress={confirm} style={[styles.button, { backgroundColor: theme.primary }]}>
            <Text style={[styles.buttonLabel, { color: theme.primaryForeground }]}>{translate('Import')}</Text>
          </Pressable>
          <Pressable testID="settings-import-cancel" accessibilityRole="button" onPress={() => setPreview(null)} style={[styles.outlineButton, { borderColor: theme.border }]}>
            <Text style={[styles.outlineLabel, { color: theme.primary }]}>{translate('Cancel')}</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  root: { gap: 12 },
  body: { fontSize: 14, lineHeight: 20 },
  error: { fontSize: 14, fontWeight: '600' },
  button: { minHeight: 52, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  buttonLabel: { fontSize: 16, fontWeight: '700' },
  outlineButton: { minHeight: 52, borderRadius: 12, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  outlineLabel: { fontSize: 16, fontWeight: '700' },
})
