import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'

const RootLayout = () => (
  <>
    <StatusBar style="auto" />
    <Stack>
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="capture/photo" options={{ title: 'Capture photo' }} />
      <Stack.Screen name="capture/audio" options={{ title: 'Voice note' }} />
      <Stack.Screen name="scan" options={{ title: 'Scan visit' }} />
      <Stack.Screen name="enrol" options={{ title: 'Connect device' }} />
    </Stack>
  </>
)

export default RootLayout
