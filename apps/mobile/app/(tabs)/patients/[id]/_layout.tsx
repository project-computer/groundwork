import { Stack } from 'expo-router'

/** Patient stack (ADR-0040): profile → read-only Visit. Visits live under
 * the Patient here, not as a tab; both routes are deep-linkable
 * (`vetcare://patients/<id>`, `.../visits/<visitId>`). */
const PatientLayout = () => <Stack screenOptions={{ headerShown: false }} />

export default PatientLayout
