import { Pressable, Text, type StyleProp, type ViewStyle } from 'react-native'
import { useTheme } from '../theme'

type PrimaryButtonProps = {
  label: string
  onPress: () => void
  disabled?: boolean
  style?: StyleProp<ViewStyle>
}

export const PrimaryButton = ({
  label,
  onPress,
  disabled = false,
  style,
}: PrimaryButtonProps) => {
  const theme = useTheme()

  return (
    <Pressable
      disabled={disabled}
      onPress={onPress}
      style={[
        {
          backgroundColor: theme.colors.primary,
          borderRadius: 12,
          padding: theme.spacing.md,
          alignItems: 'center',
          opacity: disabled ? 0.6 : 1,
        },
        style,
      ]}
    >
      <Text style={{ color: '#ffffff', fontWeight: '600' }}>{label}</Text>
    </Pressable>
  )
}
