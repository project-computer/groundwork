import { Pressable, StyleSheet, Text, View } from 'react-native'
import { Trans } from '@lingui/react/macro'
import type { Owner, Patient } from '@clinic-core/domain/types'
import { initials } from '@clinic-core/lib/format'
import { useTheme } from '../../theme'

/** One registry row: identity + MRN + owner context, tap to open. */
export const PatientRow = ({ patient, owner, onPress }: { patient: Patient; owner?: Owner; onPress: () => void }) => {
  const theme = useTheme()
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={[styles.row, { backgroundColor: theme.card, borderColor: theme.border }]}
    >
      <View style={[styles.avatar, { backgroundColor: theme.primary }]}>
        <Text style={styles.avatarText}>{initials(patient.name)}</Text>
      </View>
      <View style={styles.body}>
        <Text style={[styles.name, { color: theme.text }]}>{patient.name}</Text>
        <Text style={[styles.sub, { color: theme.muted }]}>
          <Text style={styles.mono}>{patient.mrn}</Text>
          {owner ? ` · ${owner.name}` : ''}
        </Text>
        {patient.microchip ? (
          <Text style={[styles.sub, { color: theme.muted }]}>
            <Trans>Microchip</Trans> <Text style={styles.mono}>{patient.microchip}</Text>
          </Text>
        ) : null}
      </View>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 12, alignItems: 'center', borderWidth: 1, borderRadius: 16, padding: 12 },
  avatar: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#ffffff', fontWeight: '700', fontSize: 15 },
  body: { flex: 1, gap: 2 },
  name: { fontSize: 16, fontWeight: '600' },
  sub: { fontSize: 13 },
  mono: { fontVariant: ['tabular-nums'] },
})
