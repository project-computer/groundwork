import type { ReactNode } from 'react'
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useTheme } from './theme'

export interface ScreenProps {
  title?: string
  scroll?: boolean
  refreshing?: boolean
  onRefresh?: () => void
  children: ReactNode
}

export const Screen = ({ title, scroll = true, refreshing = false, onRefresh, children }: ScreenProps) => {
  const theme = useTheme()
  const refreshControl = onRefresh ? (
    <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.primary} colors={[theme.primary]} />
  ) : undefined
  return (
    <SafeAreaView style={[styles.root, { backgroundColor: theme.background }]}>
      {title ? (
        <Text style={[styles.title, { color: theme.foreground }]} accessibilityRole="header">
          {title}
        </Text>
      ) : null}
      {scroll ? (
        <ScrollView testID="screen-scroll" contentContainerStyle={styles.content} refreshControl={refreshControl}>
          {children}
        </ScrollView>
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
