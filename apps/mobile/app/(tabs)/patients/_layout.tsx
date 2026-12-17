import { Stack } from 'expo-router'

const PatientsLayout = () => (
  <Stack screenOptions={{ headerShown: false }}>
    <Stack.Screen name="new" options={{ presentation: 'modal' }} />
  </Stack>
)

export default PatientsLayout
