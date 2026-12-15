import type { ReactNode } from 'react'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useTheme } from './theme'

export interface ScreenProps {
  title?: string
  /** false when the child manages its own scroll (FlatList screens). */
  scroll?: boolean
  children: ReactNode
}

/** Page shell for every mobile screen: safe area, themed background,
 * optional header title, scrolling padded content (ADR-0041 primitives). */
export const Screen = ({ title, scroll = true, children }: ScreenProps) => {
  const theme = useTheme()
  return (
    <SafeAreaView style={[styles.root, { backgroundColor: theme.background }]}>
      {title ? (
        <Text style={[styles.title, { color: theme.foreground }]} accessibilityRole="header">
          {title}
        </Text>
      ) : null}
      {scroll ? (
        <ScrollView contentContainerStyle={styles.content}>{children}</ScrollView>
      ) : (
        <View style={styles.content}>{children}</View>
      )}
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  title: { fontSize: 22, fontWeight: '700', paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4 },
  content: { padding: 16, gap: 12, flexGrow: 1, flex: 1 },
})
