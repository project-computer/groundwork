import { StyleSheet, Text, TextInput, View, type KeyboardTypeOptions } from 'react-native'
import { useTheme } from './theme'

export interface FieldProps {
  label?: string
  value: string
  onChangeText: (value: string) => void
  placeholder?: string
  keyboardType?: KeyboardTypeOptions
  secureTextEntry?: boolean
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters'
  testID?: string
  multiline?: boolean
  accessibilityLabel?: string
}

/** Labeled text input shell (ADR-0041): one Field shape everywhere. */
export const Field = ({ label, value, onChangeText, placeholder, keyboardType, secureTextEntry, autoCapitalize, testID, multiline, accessibilityLabel }: FieldProps) => {
  const theme = useTheme()
  return (
    <View style={styles.root}>
      {label ? <Text style={[styles.label, { color: theme.mutedForeground }]}>{label}</Text> : null}
      <TextInput
        testID={testID}
        accessibilityLabel={accessibilityLabel}
        style={[
          styles.input,
          multiline ? styles.multiline : null,
          { color: theme.foreground, borderColor: theme.inputBorder, backgroundColor: theme.card },
        ]}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={theme.mutedForeground}
        keyboardType={keyboardType}
        secureTextEntry={secureTextEntry}
        autoCapitalize={autoCapitalize ?? 'none'}
        autoCorrect={false}
        multiline={multiline}
        textAlignVertical={multiline ? 'top' : undefined}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  root: { gap: 6 },
  label: { fontSize: 13, fontWeight: '600' },
  input: { minHeight: 48, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, fontSize: 16 },
  multiline: { minHeight: 80, paddingVertical: 10 },
})
