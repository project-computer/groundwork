import { useRouter } from 'expo-router'
import { Screen } from '../../../src/components/screen'
import { BookingForm } from '../../../src/features/appointments/booking-form'
import { translate } from '../../../src/lib/i18n'

const NewAppointmentScreen = () => {
  const router = useRouter()
  return (
    <Screen title={translate('Book appointment')}>
      <BookingForm mode="book" onDone={() => router.back()} onCancel={() => router.back()} />
    </Screen>
  )
}

export default NewAppointmentScreen
