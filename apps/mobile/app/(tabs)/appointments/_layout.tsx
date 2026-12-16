import { Stack } from 'expo-router'

const AppointmentsLayout = () => (
  <Stack screenOptions={{ headerShown: false }}>
    <Stack.Screen name="new" options={{ presentation: 'modal' }} />
  </Stack>
)

export default AppointmentsLayout
