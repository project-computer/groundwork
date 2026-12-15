import type { ReactNode } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTheme, type Theme } from '../theme'

export const Screen = ({ children }: { children: ReactNode }) => {
  const theme = useTheme()
  return <View style={[styles.screen, { backgroundColor: theme.background }]}>{children}</View>
}

export const SectionTitle = ({ children }: { children: ReactNode }) => {
  const theme = useTheme()
  return <Text style={[styles.title, { color: theme.text }]}>{children}</Text>
}

export const BodyText = ({ children, muted }: { children: ReactNode; muted?: boolean }) => {
  const theme = useTheme()
  return <Text style={{ color: muted ? theme.muted : theme.text, fontSize: 15, lineHeight: 21 }}>{children}</Text>
}

export const Card = ({ children }: { children: ReactNode }) => {
  const theme = useTheme()
  return (
    <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>{children}</View>
  )
}

export const themeStyles = (theme: Theme) =>
  StyleSheet.create({
    input: {
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 12,
      paddingHorizontal: 14,
      paddingVertical: 12,
      fontSize: 16,
      color: theme.text,
      backgroundColor: theme.card,
    },
    primaryButton: {
      backgroundColor: theme.primary,
      borderRadius: 12,
      paddingVertical: 14,
      alignItems: 'center' as const,
    },
    primaryButtonText: { color: '#ffffff', fontSize: 16, fontWeight: '700' as const },
    errorText: { color: '#b3261e', fontSize: 14 },
  })

const styles = StyleSheet.create({
  screen: { flex: 1, padding: 16, gap: 12 },
  title: { fontSize: 20, fontWeight: '700' },
  card: { borderWidth: 1, borderRadius: 16, padding: 14, gap: 6 },
})
