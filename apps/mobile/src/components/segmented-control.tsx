import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useTheme } from './theme'

export interface SegmentedOption<T extends string> {
  label: string
  value: T
}

export interface SegmentedControlProps<T extends string> {
  options: readonly SegmentedOption<T>[]
  value: T
  onChange: (value: T) => void
  testID?: string
}

/** Segmented picker (e.g. EN/TH language, Phase 2 T2.6). */
export const SegmentedControl = <T extends string>({ options, value, onChange, testID }: SegmentedControlProps<T>) => {
  const theme = useTheme()
  return (
    <View style={[styles.root, { borderColor: theme.border, backgroundColor: theme.muted }]} testID={testID}>
      {options.map((option) => {
        const selected = option.value === value
        return (
          <Pressable
            key={option.value}
            onPress={() => onChange(option.value)}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            style={[styles.segment, selected ? { backgroundColor: theme.primary } : undefined]}
          >
            <Text style={[styles.label, { color: selected ? theme.primaryForeground : theme.foreground }]}>{option.label}</Text>
          </Pressable>
        )
      })}
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flexDirection: 'row', borderWidth: 1, borderRadius: 10, padding: 3, gap: 3 },
  segment: { flex: 1, minHeight: 40, borderRadius: 8, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10 },
  label: { fontSize: 14, fontWeight: '600' },
})
