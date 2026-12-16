import { StyleSheet, Text, View } from 'react-native'
import { statusTone } from '@groundwork/clinic-core/lib/format'
import { useTheme, type ThemeColors } from './theme'

export interface StatusPillProps {
  label: string
  status: string
  testID?: string
}

type ToneStyles = Record<ReturnType<typeof statusTone>, { backgroundColor: string; color: string }>

const toneStyles = (theme: ThemeColors): ToneStyles => ({
  ok: { backgroundColor: theme.accent, color: theme.accentForeground },
  warn: { backgroundColor: theme.muted, color: theme.foreground },
  bad: { backgroundColor: theme.muted, color: theme.destructive },
  info: { backgroundColor: theme.primary, color: theme.primaryForeground },
  muted: { backgroundColor: theme.muted, color: theme.mutedForeground },
})

export const StatusPill = ({ label, status, testID }: StatusPillProps) => {
  const theme = useTheme()
  const tone = toneStyles(theme)[statusTone(status)]
  return (
    <View testID={testID} style={[styles.root, { backgroundColor: tone.backgroundColor }]}>
      <Text style={[styles.label, { color: tone.color }]}>{label}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3, alignSelf: 'flex-start' },
  label: { fontSize: 12, fontWeight: '600' },
})
