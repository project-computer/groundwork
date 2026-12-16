import type { ReactNode } from 'react'
import { Ionicons } from '@expo/vector-icons'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useTheme } from './theme'

export interface ListRowProps {
  title: string
  subtitle?: string
  trailing?: ReactNode
  onPress?: () => void
  testID?: string
}

/** One tappable/non-tappable list row (44pt+ touch target, ADR-0041). */
export const ListRow = ({ title, subtitle, trailing, onPress, testID }: ListRowProps) => {
  const theme = useTheme()
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      style={({ pressed }) => [
        styles.root,
        { backgroundColor: theme.card, borderColor: theme.border, opacity: pressed ? 0.7 : 1 },
      ]}
    >
      <View style={styles.texts}>
        <Text style={[styles.title, { color: theme.foreground }]}>{title}</Text>
        {subtitle ? <Text style={[styles.subtitle, { color: theme.mutedForeground }]}>{subtitle}</Text> : null}
      </View>
      {trailing}
      {onPress ? <Ionicons name="chevron-forward" size={18} color={theme.mutedForeground} /> : null}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  root: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 56,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 8,
  },
  texts: { flex: 1, gap: 2 },
  title: { fontSize: 16, fontWeight: '600' },
  subtitle: { fontSize: 13 },
})
