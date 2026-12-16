import { Stack } from 'expo-router'

/** Pharmacy stack: catalog → product detail (batches + movements). */
const PharmacyLayout = () => (
  <Stack screenOptions={{ headerShown: false }}>
    <Stack.Screen name="[id]" options={{ headerShown: true, title: '' }} />
  </Stack>
)

export default PharmacyLayout
