import { Stack } from 'expo-router'

/** Patient stack: list → read-only profile (Visits live here, not a tab). */
export default () => <Stack screenOptions={{ headerShown: false }} />
