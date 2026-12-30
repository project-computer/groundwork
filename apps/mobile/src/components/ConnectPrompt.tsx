import { useRouter } from 'expo-router'
import { Text, View } from 'react-native'
import { useTheme } from '../theme'
import { PrimaryButton } from './PrimaryButton'

type ConnectPromptProps = {
  title: string
  message: string
  error?: string | null
}

export const ConnectPrompt = ({
  title,
  message,
  error = null,
}: ConnectPromptProps) => {
  const theme = useTheme()
  const router = useRouter()

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: theme.colors.background,
        padding: theme.spacing.lg,
        gap: theme.spacing.md,
      }}
    >
      <Text style={{ color: theme.colors.text, fontWeight: '600' }}>
        {title}
      </Text>
      <Text style={{ color: theme.colors.muted }}>{message}</Text>
      {error === null ? null : (
        <Text style={{ color: theme.colors.danger }}>{error}</Text>
      )}
      <PrimaryButton
        label="Connect this device"
        onPress={() => router.push('/enrol')}
      />
    </View>
  )
}
