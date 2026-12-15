import { Ionicons } from '@expo/vector-icons'
import { StyleSheet, Text, View } from 'react-native'
import { useTheme } from './theme'

export interface EmptyStateProps {
  title: string
  message?: string
  icon?: keyof typeof Ionicons.glyphMap
}

/** Centered nothing-here-yet state (web `empty-state` parity, ADR-0041). */
export const EmptyState = ({ title, message, icon = 'information-circle-outline' }: EmptyStateProps) => {
  const theme = useTheme()
  return (
    <View style={styles.root}>
      <Ionicons name={icon} size={36} color={theme.mutedForeground} />
      <Text style={[styles.title, { color: theme.foreground }]}>{title}</Text>
      {message ? <Text style={[styles.message, { color: theme.mutedForeground }]}>{message}</Text> : null}
    </View>
  )
}

const styles = StyleSheet.create({
  root: { alignItems: 'center', gap: 8, paddingVertical: 32, paddingHorizontal: 24 },
  title: { fontSize: 16, fontWeight: '600', textAlign: 'center' },
  message: { fontSize: 14, textAlign: 'center' },
})
