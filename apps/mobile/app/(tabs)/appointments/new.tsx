import { useLocalSearchParams, useRouter } from 'expo-router'
import { Screen } from '../../../src/components/screen'
import { BookingForm } from '../../../src/features/appointments/booking-form'
import { translate } from '../../../src/lib/i18n'

const NewAppointmentScreen = () => {
  const router = useRouter()
  const { date } = useLocalSearchParams<{ date?: string }>()
  return (
    <Screen title={translate('Book appointment')}>
      <BookingForm mode="book" initialDate={date} onDone={() => router.back()} onCancel={() => router.back()} />
    </Screen>
  )
}

export default NewAppointmentScreen
