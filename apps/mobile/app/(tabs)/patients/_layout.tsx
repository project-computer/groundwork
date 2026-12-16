import { Stack } from 'expo-router'

/** Patient stack: list → read-only profile (Visits live here, not a tab). */
const PatientsLayout = () => <Stack screenOptions={{ headerShown: false }} />

export default PatientsLayout
