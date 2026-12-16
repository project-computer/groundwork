import { useLocalSearchParams, useRouter } from 'expo-router'
import { Screen } from '../../../src/components/screen'
import { AppointmentDetails } from '../../../src/features/appointments/appointment-details'

const AppointmentDetailsScreen = () => {
  const { id } = useLocalSearchParams<{ id: string }>()
  const router = useRouter()
  return (
    <Screen>
      <AppointmentDetails appointmentId={id ?? ''} onBack={() => router.back()} />
    </Screen>
  )
}

export default AppointmentDetailsScreen
