import { Stack } from 'expo-router'

/** Appointment stack: list → details; booking is a modal over the stack. */
const AppointmentsLayout = () => (
  <Stack screenOptions={{ headerShown: false }}>
    <Stack.Screen name="new" options={{ presentation: 'modal' }} />
  </Stack>
)

export default AppointmentsLayout
