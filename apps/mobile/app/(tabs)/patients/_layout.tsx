import { Stack } from 'expo-router'

/** Patient stack: list → read-only profile (Visits live here, not a tab);
 * registration is a modal over the stack. */
const PatientsLayout = () => (
  <Stack screenOptions={{ headerShown: false }}>
    <Stack.Screen name="new" options={{ presentation: 'modal' }} />
  </Stack>
)

export default PatientsLayout
