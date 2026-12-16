import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { CLINIC_STATE_COLLECTIONS, type ClinicState, type SyncResolution } from '@groundwork/clinic-core'
import { translate } from '../lib/i18n'
import { Sheet } from './sheet'
import { useTheme } from './theme'

export interface SyncConflictSheetProps {
  visible: boolean
  /** This device's document, with its unsynced edits still in it. */
  localDocument: ClinicState
  /** The other device's copy, or null when it could not be fetched. */
  serverDocument: ClinicState | null
  onClose: () => void
  /** The user's explicit choice; the store dispatches `syncResolve`. */
  onResolve: (choice: SyncResolution['choice']) => void
  /** Re-fetch the other copy (shown when it could not be fetched). */
  onTryAgain: () => void
}

const COLLECTION_LABEL: Record<(typeof CLINIC_STATE_COLLECTIONS)[number], () => string> = {
  owners: () => translate('Owners'),
  patients: () => translate('Patients'),
  appointments: () => translate('Appointments'),
  visits: () => translate('Visits'),
  attachments: () => translate('Attachments'),
  audit: () => translate('Audit events'),
}

/** Collections whose record counts differ between the two copies. */
const differingCollections = (local: ClinicState, server: ClinicState) =>
  CLINIC_STATE_COLLECTIONS.filter((key) => local[key].length !== server[key].length)

/** ADR-0032: counts per differing collection; "use theirs" confirms before dropping local edits. */
export const SyncConflictSheet = ({
  visible,
  localDocument,
  serverDocument,
  onClose,
  onResolve,
  onTryAgain,
}: SyncConflictSheetProps) => {
  const theme = useTheme()
  const [confirmingServer, setConfirmingServer] = useState(false)
  const [wasVisible, setWasVisible] = useState(visible)
  if (visible !== wasVisible) {
    setWasVisible(visible)
    if (!visible) setConfirmingServer(false)
  }

  const differences = serverDocument ? differingCollections(localDocument, serverDocument) : []

  return (
    <Sheet visible={visible} onClose={onClose} title={translate('Sync conflict: another device changed the clinic data')}>
      {confirmingServer ? (
        <>
          <Text style={[styles.body, { color: theme.foreground }]}>
            {translate("Use the other device's version? Changes on this device that have not synced yet will be dropped.")}
          </Text>
          <Pressable
            testID="sync-conflict-confirm-server"
            accessibilityRole="button"
            onPress={() => onResolve('server')}
            style={[styles.button, { backgroundColor: theme.destructive }]}
          >
            <Text style={[styles.buttonLabel, { color: theme.primaryForeground }]}>{translate('Drop my changes and use theirs')}</Text>
          </Pressable>
          <Pressable
            testID="sync-conflict-cancel-server"
            accessibilityRole="button"
            onPress={() => setConfirmingServer(false)}
            style={[styles.outlineButton, { borderColor: theme.border }]}
          >
            <Text style={[styles.outlineLabel, { color: theme.foreground }]}>{translate('Cancel')}</Text>
          </Pressable>
        </>
      ) : (
        <>
          <Text style={[styles.body, { color: theme.mutedForeground }]}>
            {translate('This device has changes the server has not seen. Nothing is merged automatically — choose which copy to keep.')}
          </Text>
          {serverDocument ? (
            differences.length === 0 ? (
              <Text style={[styles.body, { color: theme.mutedForeground }]}>
                {translate('Both copies hold the same number of records but differ in their details.')}
              </Text>
            ) : (
              <View style={styles.counts}>
                {differences.map((key) => (
                  <View key={key} style={[styles.countRow, { borderBottomColor: theme.border }]}>
                    <Text style={[styles.countLabel, { color: theme.foreground }]}>{COLLECTION_LABEL[key]()}</Text>
                    <Text style={[styles.countValue, { color: theme.mutedForeground }]}>
                      {`${translate('This device')}: ${localDocument[key].length} · ${translate('Other device')}: ${serverDocument[key].length}`}
                    </Text>
                  </View>
                ))}
              </View>
            )
          ) : (
            <>
              <Text style={[styles.body, { color: theme.mutedForeground }]}>
                {translate("The other device's copy could not be fetched. Try again to download it before deciding.")}
              </Text>
              <Pressable
                testID="sync-conflict-try-again"
                accessibilityRole="button"
                onPress={onTryAgain}
                style={[styles.outlineButton, { borderColor: theme.border }]}
              >
                <Text style={[styles.outlineLabel, { color: theme.primary }]}>{translate('Try again')}</Text>
              </Pressable>
            </>
          )}
          <Pressable
            testID="sync-conflict-keep-mine"
            accessibilityRole="button"
            onPress={() => onResolve('local')}
            style={[styles.button, { backgroundColor: theme.primary }]}
          >
            <Text style={[styles.buttonLabel, { color: theme.primaryForeground }]}>{translate("Keep this device's version")}</Text>
          </Pressable>
          <Pressable
            testID="sync-conflict-use-theirs"
            accessibilityRole="button"
            disabled={!serverDocument}
            onPress={() => setConfirmingServer(true)}
            style={[styles.outlineButton, { borderColor: theme.border, opacity: serverDocument ? 1 : 0.5 }]}
          >
            <Text style={[styles.outlineLabel, { color: theme.primary }]}>{translate("Use the other device's version")}</Text>
          </Pressable>
        </>
      )}
    </Sheet>
  )
}

const styles = StyleSheet.create({
  body: { fontSize: 14, lineHeight: 20 },
  counts: { gap: 2 },
  countRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingVertical: 6, borderBottomWidth: 1 },
  countLabel: { fontSize: 13, fontWeight: '600' },
  countValue: { fontSize: 13 },
  button: { minHeight: 52, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  buttonLabel: { fontSize: 16, fontWeight: '700' },
  outlineButton: { minHeight: 52, borderRadius: 12, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  outlineLabel: { fontSize: 16, fontWeight: '700' },
})
